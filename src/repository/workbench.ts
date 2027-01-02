import type { ReflogEntry } from "../git/reflog";
import type { SearchHit, SearchOptions } from "../git/search";
import { diagnostic } from "../diagnostics";
import { repositoryKey } from "../platform";
import type { DocumentMode } from "../ui/files/DocumentModes";
import { type FileRequest, within, perform } from "../git/fileOperation";
import { openDocument as readRenamed } from "../git/editor";
import { resolvedPatch, type HistoryMerge } from "../git/historyMerge";
import { finishHistoryMerge, applyHistoryPatch, type HistoryPatch } from "../git/historyPatch";
import { push, type PendingPush } from "../git/write";
import { checkState, commitState, type CommitState, type CommitPlan } from "../git/commitScope";
import { rangeDetails, fromBase, type Range } from "../git/range";
import { graph, emptyBoundary, type GraphBoundary } from "../git/graph";
import { readHistoryPage, type HistoryRequest } from "./historyPage";
import { Trail, type Visit } from "./trail";
import { partial, StalePartialPreview, type PartialAction } from "../git/partial";
import { ReviewWarnings } from "../git/commitWarnings";
import type { Part } from "../git/commitParts";
import { workFiles, type DraftFile } from "../git/editor";
import type { EditorSelection } from "nsh/base";
import type { FileTreeState } from "../ui/files/tree";
import { stashFiles, stashHistory } from "../git/stashHistory";
import type { MergeDraft } from "../git/mergeBlocks";
import { StashRestoreError, stashRowKey, type Stash } from "../git/stash";
import { conflictPreview } from "../git/conflicts";
import { binaryDetails, imagePreview, type Preview } from "../git/media";
import type { Rewrite, RestorePoint } from "../git/rewrite";
import { pending, type Pending } from "../git/operation";
import type { Remote } from "../git/remotes";
import { refDestinations, remotes, type SyncRequest } from "../git/sync";
import { BranchNeedsForce, type Action, type Request, type Target } from "../git/branches";
import { runBranch } from "./branchRun";
import { snapshot, contents } from "../git/snapshot";
import { Git } from "../git/executor";
import {
  retainOperations,
  type CommandLog,
  type OperationLog,
  type OperationState,
} from "../git/commandLog";
import { t } from "../settings/i18n";
import { settings } from "../settings/store";
import { codeStyle } from "../settings/code";
import { diff } from "../git/diff";
import { combined, details } from "../git/details";
import { transition } from "../design/theme";
import {
  type HistoryOptions,
  type HistoryQuery,
  canShowHistoryGraph,
  commitById,
  historyCount,
} from "../git/history";
import type { Commit } from "../git/parse";
import { references, type Ref } from "../git/refs";
import { partition, segments, selectedLines, splitCounts, type Split } from "./hunkLists";
import { sliceId } from "../ui/files/tree";
import { nextChange, defaults, loadLists, reconcile, saveLists } from "./changelists";
import { signal } from "nsh";
import { saveWorkspace, type workspaceState } from "./workspaceState";
import * as Storage from "../settings/storage";
import { changes, statistics, workingChanges } from "../git/changes";
import type { Change } from "../git/parse";
import { Session } from "./session";
import { firstTextFile, identity, type Group } from "../ui/files/tree";

// 同一工作树关闭后立即重开时，等上一笔 Git 写操作结束再加载，避免两次写入并发。
const writes = new Map<string, Promise<void>>();
export function pendingWrite(root: string) {
  return writes.get(repositoryKey(root));
}

type ChangeVisit = Pick<Visit, "path" | "source" | "listSlice" | "hunk" | "expanded">;

export class Workbench extends Session {
  private readonly openedAt = Date.now();
  private firstHistory = true;
  private firstChanges = true;
  promptOpen = signal(false);
  repositoryPicker: () => boolean = () => false;
  closeActiveTab?: () => void;
  diffFocused = signal(false);
  canNavigate() {
    return (
      !this.disposed &&
      !this.repositoryPicker() &&
      !this.version() &&
      !this.undoTarget() &&
      !this.revisionDialog() &&
      !this.writing() &&
      !this.dialog() &&
      !this.syncDialog() &&
      !this.linkedDialog() &&
      !this.tagDetails() &&
      !this.remoteDialog() &&
      !this.stashAction() &&
      !this.moveDialog() &&
      !this.filtering() &&
      !this.rewrite() &&
      !this.restoring() &&
      !this.historyMerge() &&
      !this.discard().length &&
      !this.promptOpen() &&
      !this.fileRequest() &&
      !this.conflictReview() &&
      !this.actionChoices() &&
      !this.searchOpen() &&
      !this.quickFile()
    );
  }
  // 在弹层抢走焦点前记录来源。关闭时只恢复同一工作区里仍挂载的控件。
  focusedControl?: () => void;
  private previousControl?: () => void;
  releaseFocus(restore: () => void) {
    if (this.focusedControl === restore) this.focusedControl = undefined;
    if (this.previousControl === restore) this.previousControl = undefined;
  }
  rememberFocus() {
    this.previousControl = this.focusedControl;
  }
  restoreFocus() {
    const restore = this.previousControl;
    this.previousControl = undefined;
    if (!this.disposed) restore?.();
  }
  favorites = signal<string[]>([]);
  recentBranches = signal<string[]>([]);
  private branchStore(key: string) {
    return "branches." + key + ":" + this.repo.root;
  }
  private branchReady = Promise.all(
    ["favorites", "recent"].map(async (key) => {
      const raw = await Storage.getItem(this.branchStore(key));
      if (this.disposed) return;
      const ids = JSON.parse(raw || "[]");
      if (Array.isArray(ids))
        (key === "favorites" ? this.favorites : this.recentBranches).set(
          ids.filter((v) => typeof v === "string"),
        );
    }),
  ).catch(() => {});
  private saveBranches(key: string, ids: string[]) {
    void Storage.setItem(this.branchStore(key), JSON.stringify(ids)).catch(() =>
      this.errors.update((old) => ({ ...old, Storage: "Could not save branch preferences" })),
    );
  }
  async favorite(full: string) {
    await this.branchReady;
    if (this.disposed) return;
    const ids = this.favorites();
    this.favorites.set(ids.includes(full) ? ids.filter((id) => id !== full) : [full, ...ids]);
    this.saveBranches("favorites", this.favorites());
  }
  previousBranch() {
    const current = this.current();
    if (!current || this.pending() || this.writing() || this.busy().includes("Branches")) return;
    // 最近记录按仓库保存。上一个分支失效时不能悄悄切换至更早的分支。
    const previous = this.recentBranches().find((id) => id !== current.full);
    return previous
      ? this.refs().find((r) => r.kind === "Local" && r.full === previous && !r.worktree)
      : undefined;
  }
  switchPreviousBranch() {
    const target = this.previousBranch();
    if (target) this.request("Switch", target);
  }
  async rememberBranch() {
    await this.branchReady;
    if (this.disposed) return;
    const full = this.current()?.full;
    if (!full || this.recentBranches()[0] === full) return;
    this.recentBranches.set(
      [full, ...this.recentBranches().filter((id) => id !== full)].slice(0, 6),
    );
    this.saveBranches("recent", this.recentBranches());
  }
  stashes = signal<Stash[]>([]);
  revealStashes = signal(0);
  moveDialog = signal<import("./MoveList").MoveRequest | null>(null);
  stashAction = signal<
    | { action: "Save"; selection?: import("../git/selectedStash").StashSelection }
    | { stash: Stash; action: "Apply" | "Pop" | "Drop" }
    | null
  >(null);
  locateStash(stash: Stash) {
    this.selectedStash.set(null);
    this.anchor = "";
    this.picked.set([]);
    this.selected.set(null);
    this.tree.set(false);
    this.range.set(null);
    this.filtering.set(false);
    this.showTab("Branches");
    if (
      this.start() ||
      this.search() ||
      this.filtered() ||
      this.fileScope() ||
      this.busy().includes("History")
    ) {
      this.fileScope.set(null);
      this.exclusive.set(undefined);
      this.options.set({});
      this.branches.set([]);
      this.authors.set([]);
      this.search.set("");
      this.loadHistory();
    }
    this.target.set({ sha: stashRowKey(stash) });
  }
  recoveryStash = signal<Stash | null>(null);
  autoStash = () => settings().git.autoStash;
  stash = signal<Stash | null>(null);
  undo = signal<RestorePoint | null>(null);
  restoring = signal(false);
  rewrite = signal<Rewrite | null>(null);
  pending = signal<Pending | null>(null);
  remotes = signal<string[]>([]);
  openLinked?: (path: string) => void;
  tagDetails = signal<Ref | null>(null);
  linkedDialog = signal<import("../git/linked").LinkedAction | null>(null);
  remoteDialog = signal<{ remote: Remote; remove: boolean } | null>(null);
  syncDialog = signal<SyncRequest | null>(null);
  dialog = signal<
    "picker" | { compareTo: Pick<Ref, "sha" | "name"> & { full?: string } } | Request | null
  >(null);
  current() {
    return this.refs().find((r) => r.current);
  }
  request(
    action: Action,
    target: Target,
    switchAfterCreate?: boolean,
    confirm = false,
    initialName?: string,
  ) {
    if (this.pending() || this.writing()) return;
    // 历史按拓扑逆序显示，重放时先应用祖先。右键未选行仅操作该行。
    const commits =
      target.kind === "Commit"
        ? target.commit?.sha === target.sha
          ? [target.commit]
          : action === "Cherry-pick" && this.picked().some((c) => c.sha === target.sha)
            ? [...this.picked()].reverse()
            : this.history().filter((c) => c.sha === target.sha)
        : [];
    const request: Request = {
      action,
      target,
      initialName,
      switchAfterCreate,
      commits,
      head: this.head(),
      sha: this.headSha(),
      ref: this.current(),
    };
    if (!confirm && this.runDirect(action, request)) return;
    this.dialog.set(request);
  }
  // 参数明确且可恢复的分支操作直接执行；需要输入、危险确认或冲突时才打开确认窗。
  private runDirect(action: Action, request: Request) {
    if (this.busy().includes("Changes")) return false;
    const dirty = this.files().some((file) => file.source !== "untracked");
    const stashable = ["Switch", "Track", "Detach", "Merge", "Rebase", "Cherry-pick"].includes(
      action,
    );
    if (stashable && dirty && !this.autoStash()) return false;
    if (
      [
        "Create",
        "Rename",
        "Tag",
        "Delete",
        "Delete tag",
        "Delete remote branch",
        "Reset hard",
      ].includes(action)
    )
      return false;
    if (action === "Push ref") {
      if (request.target.kind === "Commit") return false;
      const destinations = refDestinations(request.target, this.remotes());
      if (destinations.length !== 1) return false;
      runBranch(this, request, { destination: destinations[0], preserveChecks: true });
      return true;
    }
    if (
      (action === "Cherry-pick" || action === "Revert") &&
      request.commits?.some((commit) => commit.parents.length > 1)
    )
      return false;
    if (action === "Track") {
      const name = request.target.name.split("/").slice(1).join("/");
      if (!name || this.refs().some((ref) => ref.kind === "Local" && ref.name === name))
        return false;
      runBranch(this, request, { name, autoStash: true });
      return true;
    }
    runBranch(this, request, { autoStash: stashable });
    return true;
  }
  // 写入后不切换左侧面板；只有 Commit 视图失去选中对象时回到进入前的面板。
  resetNavigation() {
    this.clearHistoryNavigation();
    if (this.tab() === "Commit") this.leaveCommit();
  }
  // 清理历史筛选与选中状态，不改变当前面板，用于写入后定位结果提交。
  private clearHistoryNavigation() {
    if (this.reflog()) this.showReflog(false);
    this.range.set(null);
    this.selectedStash.set(null);
    this.target.set(null);
    this.anchor = "";
    this.selected.set(null);
    this.picked.set([]);
    this.search.set("");
    this.options.set({});
    this.branches.set([]);
    this.authors.set([]);
    this.fileScope.set(null);
    this.exclusive.set(undefined);
    this.filtering.set(false);
  }
  // 删除引用不改变面板。移除失效的分支筛选，仍可达的提交继续保留在历史中。
  async afterBranchDelete(git: Git, ref: Ref) {
    if (this.branches().includes(ref.full))
      this.branches.set(this.branches().filter((branch) => branch !== ref.full));
    let removed = false;
    if (ref.kind === "Local") {
      try {
        removed = !!(
          await git.run([
            "rev-list",
            "--max-count=1",
            ref.sha,
            "--not",
            "--exclude=refs/stash",
            "--all",
            "--",
          ])
        ).trim();
      } catch {
        // 可达性检查失败时交给写入后的历史刷新重新读取。
      }
      if (removed) {
        this.pages = this.pages.map((page) => page.filter((row) => row.sha !== ref.sha));
        const rows = this.history().filter((row) => row.sha !== ref.sha);
        this.positions = new Map(rows.map((row, index) => [row.sha, index]));
        this.history.set(rows);
        this.resetGraph();
      }
    }
    const clear =
      ref.kind === "Remotes" ||
      (removed &&
        (this.selected()?.sha === ref.sha || this.picked().some((row) => row.sha === ref.sha)));
    if (this.target()?.full === ref.full || clear) this.target.set(null);
    if (clear) {
      this.selected.set(null);
      this.selectedStash.set(null);
      this.picked.set([]);
      this.anchor = "";
      this.range.set(null);
      this.tree.set(false);
      if (this.tab() === "Commit") this.leaveCommit();
    }
  }
  private historyAfterWrite = "";
  focusAfterWrite(revision = "HEAD") {
    this.historyAfterWrite = revision;
  }
  discard = signal<Change[]>([]);
  discardAction = signal<"Move to Trash" | "Discard Changes">("Discard Changes");
  retryPush = signal<PendingPush | null>(null);
  async pushCreated(git: Git, request: PendingPush) {
    this.transfer.set(git);
    try {
      await push(git, request);
      this.retryPush.set(null);
    } catch (e) {
      this.retryPush.set(request);
      throw Error(
        "Committed locally · " +
          request.sha.slice(0, 8) +
          "\n" +
          (git.cancelled ? "Push stopped. Verify remote status." : "Push failed · " + String(e)),
      );
    }
  }
  transfer = signal<Git | null>(null);
  writing = signal("");
  notice = signal("");
  fileUndo?: { expires: number; run: (git: Git) => Promise<void> };
  rememberUndo(state: CommitState, paths: string[], run: (git: Git) => Promise<void>) {
    if (this.disposed) return;
    const expires = Date.now() + 15000;
    const item = {
      expires,
      run: async (git: Git) => {
        if (
          Date.now() > expires ||
          paths.some((path) => this.fileDrafts.has(path)) ||
          (await pending(git))
        )
          throw Error("Undo unavailable. Refresh changes first.");
        checkState(state, await commitState(git));
        await run(git);
      },
    };
    this.fileUndo = item;
    setTimeout(() => {
      if (this.fileUndo === item) this.fileUndo = undefined;
    }, 15000);
  }
  // 仅记录用户写入操作及其完整命令输出；读取查询不进入日志。
  operations = signal<OperationLog[]>([]);
  private operationSerial = 0;
  failedOperation = signal<number | null>(null);
  consoleTarget = signal<number | null>(null);
  // 仅允许定位到当前未确认错误所属的写入。日志清空后不能回退到其他失败记录。
  failedLog() {
    const id = this.failedOperation();
    return this.operations().find((op) => op.id === id && op.state === "Failed");
  }
  // 最近一次失败的写入操作名称，用于错误入口和详情弹窗标题。
  failure = signal("");
  acknowledgeErrors() {
    super.acknowledgeErrors();
    this.failedOperation.set(null);
    this.failure.set("");
  }
  private updateOperation(id: number, update: (op: OperationLog) => OperationLog) {
    if (this.disposed) return;
    this.operations.update((old) => {
      const next = old.map((op) => (op.id === id ? update(op) : op));
      return retainOperations(next);
    });
  }
  private finishOperation(id: number, state: OperationState, error?: string) {
    this.updateOperation(id, (op) => ({
      ...op,
      state,
      error,
      duration: Math.max(0, Date.now() - op.at),
    }));
  }
  async write(
    label: string,
    run: (git: Git) => Promise<void | HistoryMerge>,
    preserveChecks = false,
    refreshScope: "all" | "changes" = "all",
  ) {
    const writeKey = repositoryKey(this.repo.root);
    if (this.disposed || this.writing() || this.busy().includes("Changes") || writes.has(writeKey))
      return;
    let done!: () => void;
    writes.set(
      writeKey,
      new Promise<void>((resolve) => {
        done = resolve;
      }),
    );
    this.retryPush.set(null);
    diagnostic("write.start");
    this.fileUndo = undefined;
    this.writing.set(label);
    this.notice.set("");
    this.failure.set("");
    this.clearError("Write");
    this.failedOperation.set(null);
    this.consoleTarget.set(null);
    const operationId = ++this.operationSerial;
    const operation: OperationLog = {
      id: operationId,
      at: Date.now(),
      label,
      state: "Running",
      commands: [],
    };
    this.operations.update((old) => retainOperations([operation, ...old]));
    const log = (entry: CommandLog, done: boolean) => {
      this.updateOperation(operationId, (op) => {
        if (!done) return { ...op, commands: [...op.commands, entry] };
        const index = op.commands.findIndex((command) => command.id === entry.id);
        if (index < 0) return op;
        const commands = op.commands.slice();
        commands[index] = entry;
        return { ...op, commands };
      });
    };
    // 读取可随视图销毁。写入必须等待 Git 退出，避免取消时留下不确定的索引状态。
    const git = new Git(this.repo.root, log, true);
    let completed = false,
      pausedForReview = false;
    try {
      const plan = await run(git);
      diagnostic("write.done", { ms: Date.now() - operation.at });
      if (this.disposed) return;
      if (plan) {
        // 仅做了只读检查，等待解决后才产生写入记录和成功提示。
        this.operations.update((rows) => rows.filter((row) => row.id !== operationId));
        this.historyMerge.set({ plan, index: 0 });
        return;
      }
      completed = true;
      this.finishOperation(operationId, "Succeeded");
      // 编辑器已在内容区显示保存状态，频繁保存无需弹出通知。
      if (label !== "Save file") this.notice.set(label + " succeeded");
      if (!preserveChecks) this.checkFiles(new Set());
    } catch (e) {
      if (e instanceof ReviewWarnings) {
        // 尚未执行提交，保留选择及临时预览，等用户决定。
        pausedForReview = true;
        this.operations.update((rows) => rows.filter((row) => row.id !== operationId));
        return;
      }
      if (e instanceof BranchNeedsForce) {
        // 普通删除的合并检查未通过，等待二次确认，不记录为写入失败。
        this.operations.update((rows) => rows.filter((row) => row.id !== operationId));
        return;
      }
      if (!this.disposed) {
        diagnostic("write.failed", { error: e, ms: Date.now() - operation.at });
        this.finishOperation(operationId, "Failed", String(e));
        this.failedOperation.set(operationId);
        this.failure.set(
          e instanceof StashRestoreError
            ? "Restore saved edits"
            : this.retryPush()
              ? "Push"
              : label,
        );
        this.setError("Write", String(e));
      }
    } finally {
      writes.delete(writeKey);
      done();
      this.transfer.set(null);
      this.writing.set("");
      // 失败时可能已发生部分写入，按整个仓库重新校验。
      if (!this.disposed && !pausedForReview) this.refresh(completed ? refreshScope : "all");
    }
  }
  // 写入完成回调可能继续持有工作台。关窗或切库时先断开大对象引用，不等待子进程退出。
  fileDrafts = new Map<string, DraftFile>();
  // 切换工作区时只保留文件标识、定位与草稿，不保留原生编辑器和完整文件列表。
  editorPath = signal<string | null>(null);
  blameCursor?: (path: string) => { line: number; text: string } | undefined;
  editorLine = signal<number | null>(null);
  editorTabs = signal<Change[]>([]);
  editorLocations = new Map<
    string,
    {
      mode?: DocumentMode;
      readerY?: number;
      selections?: EditorSelection[];
      offset?: { x: number; y: number };
    }
  >();
  fileRequest = signal<FileRequest | null>(null);
  revealSequence = signal(0);
  closedFiles = signal<string[]>([]);
  lastClosed() {
    const files = this.workingFiles();
    return this.closedFiles().find((path) => !files.length || files.some((f) => f.path === path));
  }
  rememberClosed(files: Change[]) {
    const paths = files.map((f) => f.path).reverse();
    const active = this.editorPath();
    if (active && paths.includes(active)) paths.unshift(active);
    this.closedFiles.set([...new Set([...paths, ...this.closedFiles()])].slice(0, 20));
  }
  recentFiles = signal<string[]>([]);
  async applyFile(request: FileRequest, name: string) {
    const { action, path } = request;
    const moving = action === "Rename…" || action === "Move to Trash…";
    let focus: string | undefined;
    await this.write(
      action,
      async (git) => {
        if (
          moving &&
          this.files().some(
            (f) =>
              within(f.path, path) && (f.source === "conflict" || this.parts().has(identity(f))),
          )
        )
          throw Error("Resolve conflicts and partial selections first");
        const dest = await perform(git, request, name);
        if (action === "New File…" || (action === "Duplicate…" && !request.folder)) focus = dest;
        if (!moving) return;
        const remap = (old: string) =>
          within(old, path) ? (dest ? dest + old.slice(path.length) : "") : old;
        const active = this.editorPath();
        const tabs = this.editorTabs()
          .map((f) => ({ ...f, path: remap(f.path) }))
          .filter((f) => f.path);
        for (const [key, value] of [...this.editorLocations]) {
          if (!within(key, path)) continue;
          this.editorLocations.delete(key);
          if (dest) this.editorLocations.set(remap(key), value);
        }
        for (const [key, draft] of [...this.fileDrafts]) {
          if (!within(key, path) || !dest) continue;
          const next = remap(key);
          // 原始内容继续用于保存前校验，只有补丁中的路径头需要重新读取。
          const disk = await readRenamed(git, next).catch(() => null);
          this.fileDrafts.delete(key);
          this.fileDrafts.set(next, {
            text: draft.text,
            original: { ...draft.original, path: next, pathHeader: disk?.pathHeader ?? "" },
          });
        }
        this.editorTabs.set(tabs);
        this.closedFiles.set(this.closedFiles().map(remap).filter(Boolean));
        this.recentFiles.set(this.recentFiles().map(remap).filter(Boolean));
        if (this.lastEditor) this.lastEditor = remap(this.lastEditor) || null;
        if (active && within(active, path)) {
          focus = remap(active) || tabs.at(-1)?.path;
          this.editorPath.set(null);
        }
        const state = this.lists();
        this.lists.set({
          ...state,
          assignments: state.assignments.flatMap(([key, id]): [string, string][] =>
            remap(key) ? [[remap(key), id]] : [],
          ),
        });
        this.persist();
      },
      true,
    );
    if (focus && !this.disposed) this.openEditor(focus);
  }
  workViews = new Map<string, FileTreeState>();
  filesTree: FileTreeState = {};
  workingFiles = signal<Change[]>([]);
  reflog = signal(false);
  reflogRefresh = signal(0);
  reflogEntry = signal<ReflogEntry | null>(null);
  private restoreHistorySelection?: () => void;
  selectReflog(entry: ReflogEntry) {
    if (!this.reflog()) return;
    if (!this.restoreHistorySelection) {
      const visit = this.visit(),
        selected = this.selected(),
        picked = this.picked(),
        stash = this.selectedStash();
      this.restoreHistorySelection = () => {
        this.selected.set(selected);
        this.picked.set(picked);
        this.selectedStash.set(stash);
        this.range.set(visit.range ?? null);
        this.tree.set(!!visit.tree);
        this.anchor = visit.anchor ?? "";
        this.showTab(visit.tab, visit);
        this.restoreChange(visit, false);
      };
    }
    this.target.set(null);
    this.selectedStash.set(null);
    this.range.set(null);
    this.tree.set(false);
    this.picked.set([entry.commit]);
    this.selected.set(entry.commit);
    this.reflogEntry.set(entry);
    this.sidebar.set(true);
    this.showTab("Commit");
  }
  showReflog(open: boolean) {
    if (open) {
      if (this.editorPath() !== null) this.switchPanel("Changes");
      this.version.set(null);
      this.full.set(false);
      this.reading.set(false);
      this.reflogRefresh.update((n) => n + 1);
    }
    this.reflog.set(open);
    if (!open) {
      this.reflogEntry.set(null);
      this.restoreHistorySelection?.();
      this.restoreHistorySelection = undefined;
    }
  }
  conflictReview = signal(false);
  actionChoices = signal<import("./ActionPicker").Choice[] | null>(null);
  undoTarget = signal<import("../git/undoCommit").UndoTarget | null>(null);
  recoveredMessage = signal("");
  lastCreated: import("../git/undoCommit").UndoTarget | null = null;
  searchOpen = signal(false);
  paletteQuery = "";
  lastSearch?: {
    options: SearchOptions;
    results?: { hits: SearchHit[]; limited: boolean };
    page: number;
    selected?: string;
  };
  searchOptions = signal<SearchOptions>(
    this.lastSearch?.options ?? {
      query: "",
      folder: "",
      extension: "",
      word: false,
      matchCase: false,
      untracked: false,
    },
  );
  editorHit?: SearchHit;
  quickFile = signal(false);
  private lastEditor: string | null = null;
  private editorOrigin: Visit | null = null;
  private beforeCommit = "Changes";
  changeCount = signal({ total: 0, untracked: 0, conflicts: 0 });
  closeQuickFile() {
    this.quickFile.set(false);
    if (this.tab() !== "Files") {
      this.cancel("Working files");
      this.workingFiles.set([]);
    }
  }
  loadWorkingFiles() {
    if (this.tab() === "Files" || this.quickFile())
      void this.read("Working files", workFiles, (files) => this.workingFiles.set(files));
  }
  temporaryTab = signal("");
  previewFile(path: string) {
    if (this.writing()) return;
    if (!this.diffOptions().previewTabs) return this.openEditor(path);
    const tabs = this.editorTabs();
    if (tabs.some((f) => f.path === path)) {
      const temporary = this.temporaryTab() === path;
      this.openEditor(path);
      if (temporary) this.temporaryTab.set(path);
      return;
    }
    const previous = this.temporaryTab();
    if (previous && !this.fileDrafts.has(previous)) {
      this.editorTabs.set(tabs.filter((f) => f.path !== previous));
      this.editorLocations.delete(previous);
    }
    this.openEditor(path);
    this.temporaryTab.set(path);
  }
  openEditor(path: string, line: number | null = null, hit?: SearchHit) {
    if (this.disposed || this.writing() || !path) return;
    if (this.temporaryTab() === path) this.temporaryTab.set("");
    this.sidebar.set(true);
    this.visitEditor(path);
    this.lastEditor = path;
    this.editorHit = hit;
    this.editorLine.set(line);
    if (this.tab() !== "Files") {
      const fromDiff =
        this.active() &&
        !this.selectedStash() &&
        (this.tab() === "Changes" || this.tab() === "Commit");
      this.editorOrigin = fromDiff ? this.visit() : null;
      if (this.editorOrigin) this.trail.record(this.editorOrigin);
      this.switchPanel("Files");
    }
    if (this.editorPath() === path) this.revealSequence.update((n) => n + 1);
    this.editorPath.set(path);
  }
  visitEditor(path: string) {
    if (this.closedFiles().includes(path))
      this.closedFiles.set(this.closedFiles().filter((f) => f !== path));
    if (this.recentFiles()[0] !== path)
      this.recentFiles.set([path, ...this.recentFiles().filter((f) => f !== path)].slice(0, 30));
  }
  closeEditor() {
    this.rememberClosed(this.editorTabs());
    this.temporaryTab.set("");
    this.editorTabs.set([]);
    this.editorLocations.clear();
    this.lastEditor = null;
    this.editorPath.set(null);
    const origin = this.editorOrigin;
    if (origin && this.trail.consume(origin) && origin.tab === "Commit")
      return this.openVisit(origin);
    this.switchPanel("Changes");
    if (origin?.tab === "Changes") this.restoreChange(origin);
  }
  switchPanel(tab: string) {
    if (tab === this.tab()) return;
    if (this.reflogEntry()) {
      this.reflogEntry.set(null);
      this.restoreHistorySelection = undefined;
      this.selected.set(null);
    }
    if (this.tab() === "Commit") {
      // 只保留历史列表的单行定位，不让隐藏的多选或比较继续影响操作范围。
      if (this.selectedStash()) this.selected.set(null);
      this.selectedStash.set(null);
      this.picked.set([]);
      this.anchor = this.selected()?.sha ?? "";
      this.range.set(null);
      this.tree.set(false);
    }
    this.showTab(tab);
  }
  leaveCommit() {
    if (this.tab() === "Commit") this.switchPanel(this.beforeCommit);
  }
  fileNavigationOrder = signal<Change[]>([]);
  navigateFile(file: Change) {
    this.revealChange.set(file);
    this.showFile(file);
  }
  revealChange = signal<Change | null>(null);
  showInChanges(path: string) {
    const file = this.files().find((f) => f.path === path);
    if (!file) return;
    this.switchPanel("Changes");
    this.revealChange.set(file);
    this.showFile(file);
  }
  mergeDrafts = new Map<string, MergeDraft>();
  lastConflict = "";
  compareConflict = signal(false);
  draftVersion = signal(0);
  // 仅统计本次操作在应用内实际解决且已从未合并列表消失的文件。
  resolvedFiles = signal(new Set<string>());
  private resolvedPath = "";
  // 成功后交给 Changes 的最新查询定位，写入失败或用户已切换文件时不跳转。
  resolveConflict(path: string, label: string, run: (git: Git) => Promise<void>) {
    return this.write(label, async (git) => {
      await run(git);
      this.mergeDrafts.delete(path);
      this.resolvedPath = path;
    });
  }
  closedGroups = signal(new Set<string>());
  expandedFolders = signal(new Set<string>());
  private resumeFile = "";
  private savedWorkspace?: string;
  restoreWorkspace(state: ReturnType<typeof workspaceState>) {
    this.savedWorkspace = JSON.stringify(state);
    this.recentFiles.set(state.recent);
    this.tab.set(state.tab);
    this.closedGroups.set(new Set(state.closed));
    this.expandedFolders.set(new Set(state.expanded));
    this.resumeFile = state.file;
  }
  async saveWorkspace() {
    // 未从仓库读取过偏好的临时工作台没有写回权限。
    if (this.disposed || this.savedWorkspace === undefined) return;
    const active = this.active();
    const state = {
      tab: "Changes",
      recent: this.recentFiles(),
      closed: [...this.closedGroups()].slice(0, 200),
      expanded: [...this.expandedFolders()].slice(0, 200),
      file:
        this.tab() === "Changes" && active && active.source !== "conflict"
          ? identity(active)
          : this.resumeFile,
    };
    const serialized = JSON.stringify(state);
    if (serialized === this.savedWorkspace) return;
    try {
      await saveWorkspace(this.repo.root, state);
      if (!this.disposed) this.savedWorkspace = serialized;
    } catch (error) {
      diagnostic("settings.failed", { error });
    }
  }
  override dispose() {
    this.fileUndo = undefined;
    if (this.disposed) return;
    void this.saveWorkspace();
    // 先断开窗口回调并停止读取，避免清空信号时重新发起请求。写操作继续持有自己的锁。
    super.dispose();
    this.repositoryPicker = () => false;
    this.openLinked = undefined;
    this.closeActiveTab = undefined;
    this.revealChange.set(null);
    this.resolvedFiles.set(new Set());
    this.resolvedPath = "";
    this.lastConflict = "";
    this.pending.set(null);
    this.scrollAnchor.set(null);
    this.historyTop = "";
    this.remotes.set([]);
    this.recentAuthors.set([]);
    this.activationPending.set(false);
    this.conflictReview.set(false);
    this.actionChoices.set(null);
    this.reflog.set(false);
    this.reflogEntry.set(null);
    this.restoreHistorySelection = undefined;
    this.range.set(null);
    this.savedWorkspace = undefined;
    this.resumeFile = "";
    this.closedGroups.set(new Set());
    this.expandedFolders.set(new Set());
    this.previousChange = undefined;
    this.workViews.clear();
    this.filesTree = {};
    this.fileOrigin = undefined;
    this.displayed = { text: "" };
    this.search.set("");
    this.appliedPaths = [];
    this.committedPaths.clear();
    this.splits.set(new Map());
    this.fileNavigationOrder.set([]);
    this.trail.clear();
    this.comparisonOrigin = undefined;
    this.resetGraph();
    this.historyMerge.set(null);
    this.mergeDrafts.clear();
    this.fileDrafts.clear();
    this.previousControl = this.focusedControl = undefined;
    this.operations.set([]);
    this.failure.set("");
    this.version.set(null);
    this.revisionDialog.set(null);
    this.editorPath.set(null);
    this.workingFiles.set([]);
    this.editorTabs.set([]);
    this.temporaryTab.set("");
    this.editorOrigin = null;
    this.lastEditor = null;
    this.fileRequest.set(null);
    this.closedFiles.set([]);
    this.recentFiles.set([]);
    this.favorites.set([]);
    this.recentBranches.set([]);
    this.editorLocations.clear();
    this.editorLine.set(null);
    this.selectedStash.set(null);
    this.pages = [];
    this.clearRows();
    this.historyTotal.set(null);
    this.files.set([]);
    this.refs.set([]);
    this.stash.set(null);
    this.stashes.set([]);
    this.moveDialog.set(null);
    this.stashAction.set(null);
    this.linkedDialog.set(null);
    this.tagDetails.set(null);
    this.remoteDialog.set(null);
    this.recoveryStash.set(null);
    this.target.set(null);
    this.undo.set(null);
    this.fileScope.set(null);
    this.exclusive.set(undefined);
    this.syncDialog.set(null);
    this.selected.set(null);
    this.picked.set([]);
    this.active.set(null);
    this.detail.set({ body: "", files: [] });
    this.preview.set({});
    this.stagingDiff.set(null);
    this.otherDiff.set(null);
    this.checkFiles(new Set());
    this.commitState.set(null);
    this.retryPush.set(null);
    this.discard.set([]);
    this.dialog.set(null);
    this.rewrite.set(null);
    this.pausedPlan = null;
    this.lists.set(defaults());
    this.authors.set([]);
    this.options.set({});
    this.branches.set([]);
  }
  commitState = signal<CommitState | null>(null);
  commitFiles() {
    return this.lists().staging
      ? this.files().filter((f) => f.source === "index")
      : this.included();
  }
  planCommit(amend: string): CommitPlan {
    const state = this.commitState();
    if (!state) throw Error("Refresh changes first.");
    const independent = !this.lists().staging;
    return {
      files: this.commitFiles(),
      state,
      amend,
      independent,
      parts: independent ? this.parts() : new Map(),
    };
  }
  invalidSelection = signal("");
  checked = signal(new Set<string>());
  committedPaths = new Set<string>();
  splits = signal(new Map<string, Split>());
  moveBlock(file: Change, preview: string, ids: number[], list: string, state = this.lists()) {
    const base = this.commitState();
    if (
      !base ||
      this.writing() ||
      state.staging ||
      file.source !== "work" ||
      file.status !== "M" ||
      this.preview().patch !== preview ||
      !state.lists.some((l) => l.id === list)
    )
      return;
    const wanted = new Set(ids);
    const runs = segments(preview).filter((r) => r.ids.some((i) => wanted.has(i)));
    if (!runs.length || runs.some((r) => !r.unique || r.ids.some((i) => !wanted.has(i)))) {
      this.setError("Changelist", t("This change cannot be identified uniquely."));
      return;
    }
    const path = file.path,
      branch = base.branch || base.head;
    const keys = new Set(runs.map((r) => r.key));
    const saved = state.hunks ?? [];
    const other = saved.filter((a) => a.path !== path || a.branch !== branch);
    const owner = new Map(state.assignments).get(path) ?? state.active;
    const entries = saved.filter((a) => a.path === path && a.branch === branch && !keys.has(a.key));
    const existing = this.splits().get(path);
    if (existing && existing.preview !== preview) {
      this.refresh("changes");
      return;
    }
    if (list !== owner) for (const key of keys) entries.push({ path, branch, key, list });
    const { kept, split } = partition(preview, this.diffOptions().context, owner, entries);
    const next = new Map(this.splits());
    if (kept.length) next.set(path, split);
    else next.delete(path);
    this.splits.set(next);
    this.updateLists({ ...state, hunks: [...other, ...kept] });
    if (this.active()?.path === path)
      this.active.set({ ...file, listSlice: kept.length ? list : undefined });
  }
  // 树里的多个分组副本合成为一个工作区文件的行选择，沿用原来的预览与提交校验。
  checkRows(next: Set<string>, touched: string[], only = false) {
    const files = new Set(next),
      reset = new Set(touched);
    const updates = new Map<string, Part | undefined>();
    for (const [path, split] of this.splits()) {
      const id = "work:" + path;
      const previous = selectedLines(split, this.checked().has(id), this.parts().get(id));
      const selected = only ? new Set<number>() : new Set(previous);
      let dirty = only;
      for (const [list, lines] of split.groups) {
        const key = sliceId(id, list);
        const on = files.delete(key);
        if (!only && !reset.has(key)) continue;
        dirty = true;
        const preserve = only && lines.some((i) => previous.has(i));
        for (const line of lines)
          if (on && (!preserve || previous.has(line))) selected.add(line);
          else selected.delete(line);
      }
      if (!dirty && this.checked().has(id)) files.add(id);
      if (dirty)
        updates.set(
          id,
          selected.size
            ? { preview: split.preview, context: split.context, total: split.total, ids: selected }
            : undefined,
        );
    }
    this.checkFiles(files, only ? [] : touched);
    for (const [id, part] of updates) this.setPart(id, part);
  }
  parts = signal(new Map<string, Part>());
  checkFiles(next: Set<string>, touched: string[] = []) {
    const reset = new Set(touched);
    this.parts.set(new Map([...this.parts()].filter(([id]) => next.has(id) && !reset.has(id))));
    this.checked.set(next);
  }
  setPart(id: string, part?: Part) {
    const next = new Set(this.checked()),
      parts = new Map(this.parts());
    if (part) {
      next.add(id);
      parts.set(id, part);
    } else {
      next.delete(id);
      parts.delete(id);
    }
    this.parts.set(parts);
    this.checked.set(next);
  }
  async applyPartial(
    file: Change,
    preview: string,
    context: number,
    ids: Set<number>,
    action: PartialAction,
  ) {
    const id = identity(file);
    const selection = this.parts().get(id);
    await this.write(
      action,
      async (git) => {
        try {
          await partial(git, file, preview, context, ids, action);
        } catch (error) {
          if (
            error instanceof StalePartialPreview &&
            selection?.preview === preview &&
            this.parts().get(id) === selection
          )
            this.setPart(id);
          throw error;
        }
        if (selection && this.parts().get(id) === selection) this.setPart(id);
      },
      true,
      "changes",
    );
  }
  included() {
    return this.files().filter((f) => this.checked().has(identity(f)));
  }
  files = signal<Change[]>([]);
  active = signal<Change | null>(null);
  tab = signal("Changes");
  sidebar = signal(true);
  head = signal("");
  headSha = signal("");
  refs = signal<Ref[]>([]);
  target = signal<{ sha: string; full?: string; top?: string } | null>(null);
  selected = signal<Commit | null>(null);
  filterTab = signal("Branches");
  filtering = signal(false);
  fileScope = signal<{ path: string; revision: string } | null>(null);
  trail = new Trail();
  historyTop = "";
  diffHunk: number | undefined;
  restoreHunk = signal<number | null>(null);
  private displayed: HistoryQuery = { text: "" };
  private visit(): Visit {
    const index = this.historyIndex(this.selected()?.sha);
    const size = this.windowOptions.pageSize;
    return {
      offset: index < 0 ? undefined : this.start() + index - (index % size),
      query: this.displayed,
      comparisonOrigin: this.range() || this.exclusive() ? this.comparisonOrigin : undefined,
      range: this.range(),
      sha:
        this.selectedStash() || (this.displayed.file && index < 0)
          ? ""
          : (this.selected()?.sha ?? ""),
      top: this.historyTop,
      tab: this.tab(),
      full: this.target()?.full,
      tree: this.tree(),
      path: this.tab() === "Files" ? (this.editorPath() ?? undefined) : this.active()?.path,
      source: this.active()?.source,
      picked: this.picked().length > 1 ? this.picked().map((c) => c.sha) : undefined,
      anchor: this.anchor,
      hunk: this.diffHunk,
      expanded: this.expandedDiff(),
      listSlice: this.active()?.listSlice,
    };
  }
  private restoreChange(to: ChangeVisit, reveal = true) {
    if (!to.path || this.tab() !== "Changes") return;
    const file =
      this.files().find((f) => f.path === to.path && f.source === to.source) ??
      this.files().find((f) => f.source === to.source && f.status === "R" && f.oldPath === to.path);
    if (!file) return;
    const target =
      to.listSlice && this.splits().get(file.path)?.groups.has(to.listSlice)
        ? { ...file, listSlice: to.listSlice }
        : file;
    // 普通面板切换保留筛选与多选。后退和显式跳转才展开目录定位。
    if (reveal) this.revealChange.set(target);
    this.showFile(target, !!to.expanded);
    if (to.hunk !== undefined) this.restoreHunk.set(to.hunk);
  }
  private remember() {
    this.trail.record(this.visit());
  }
  travel(next: boolean) {
    const to = this.trail.move(this.visit(), next);
    if (to) this.openVisit(to);
  }
  editorBlame = signal(false);
  // 已加载的亲缘节点可在当前筛选和分页窗口内直接选中。文件历史的父提交可能未改动该文件，需要回到完整历史。
  followCommit(sha: string) {
    if (!sha || this.busy().includes("History")) return;
    const row = this.history()[this.historyIndex(sha)];
    if (!row || this.fileScope()) return this.jump(sha);
    this.select(row);
    this.target.set({ sha });
  }
  jump(sha: string, path?: string) {
    if (!sha) return;
    this.remember();
    this.openVisit({ query: { text: "" }, sha, path, tab: "Commit" });
  }
  private openVisit(to: Visit) {
    if (this.reflog()) this.showReflog(false);
    const q = to.query;
    this.comparisonOrigin = to.comparisonOrigin;
    this.search.set(q.text);
    this.branches.set(q.branches ?? []);
    this.authors.set(q.authors ?? []);
    if (!q.file) this.fileOrigin = undefined;
    this.exclusive.set(q.exclusive);
    this.fileScope.set(q.file ?? null);
    this.options.set(q.options ?? {});
    this.filtering.set(false);
    this.sidebar.set(true);
    this.full.set(false);
    this.version.set(null);
    this.selectedStash.set(null);
    this.selected.set(null);
    this.picked.set([]);
    this.anchor = "";
    this.tree.set(false);
    this.range.set(null);
    // 仅恢复仍打开的编辑标签，已关闭的草稿不由导航重新创建。
    if (to.tab === "Files") {
      this.lastEditor =
        to.path && this.editorTabs().some((f) => f.path === to.path) ? to.path : null;
      if (this.tab() === "Files") this.editorPath.set(this.lastEditor);
    }
    this.showTab(to.tab === "Commit" && !to.sha ? "Changes" : to.tab);
    this.target.set(to.sha ? { sha: to.sha, full: to.full } : null);
    this.clearRows();
    this.pages = [];
    this.start.set(0);
    this.loadHistory({ restore: to });
  }
  private fileOrigin?: Visit;
  follow(file: Change | null) {
    const originCommit = this.selected();
    if (this.reflog()) this.showReflog(false);
    if (!file && this.fileOrigin) {
      const origin = this.fileOrigin;
      this.fileOrigin = undefined;
      this.remember();
      this.openVisit(origin);
      return;
    }
    if (file && !this.fileScope()) this.fileOrigin = this.visit();
    this.remember();
    this.filtering.set(false);
    const revision =
      file?.source === "commit"
        ? (file.range?.to?.sha ?? (file.revision ?? originCommit)?.sha)
        : "HEAD";
    if (this.tab() === "Files") this.switchPanel("Changes");
    const path = file?.source === "commit" ? file.path : (file?.oldPath ?? file?.path);
    this.exclusive.set(undefined);
    this.fileScope.set(path && revision ? { path, revision } : null);
    this.full.set(false);
    this.loadHistory();
  }
  exclusive = signal<HistoryQuery["exclusive"]>(undefined);
  onlyIn(range: Range, side: "from" | "to") {
    if (!range.from || !range.to) return;
    this.remember();
    this.openVisit({
      comparisonOrigin: this.comparisonOrigin,
      query: { text: "", exclusive: { from: range.from, to: range.to, side } },
      sha: "",
      tab: "Branches",
    });
  }
  branches = signal<string[]>([]);
  authors = signal<string[]>([]);
  options = signal<HistoryOptions>({});
  recentAuthors = signal<string[]>([]);
  submitSearch() {
    if (this.displayed.text !== this.search()) this.applyFilters();
  }
  showRefHistory(full: string) {
    if (this.fileScope() || !this.refs().some((r) => r.full === full)) return;
    if (this.branches().length === 1 && this.branches()[0] === full) return;
    this.branches.set([full]);
    this.applyFilters();
  }
  applyFilters() {
    this.remember();
    if (this.branches().length) this.exclusive.set(undefined);
    this.target.set(null);
    this.selectedStash.set(null);
    this.picked.set([]);
    this.selected.set(null);
    this.range.set(null);
    this.tree.set(false);
    this.anchor = "";
    if (this.tab() === "Commit") this.showTab("Changes");
    this.clearRows();
    this.start.set(0);
    this.pages = [];
    this.loadHistory();
  }
  filtered() {
    return (
      this.branches().length +
      this.authors().length +
      Object.values(this.options()).filter(Boolean).length
    );
  }
  focusSearch = signal(0);
  focusTree = signal(0);
  private previousChange?: ChangeVisit;
  // 只在用户主动切换面板时恢复预览，命令跳转自行指定目标。
  activatePanel(tab: string, keyboard = false) {
    const returning = this.tab() !== tab && tab === "Changes";
    this.switchPanel(tab);
    if (returning && this.previousChange && !this.active())
      this.restoreChange(this.previousChange, false);
    if (keyboard) this.focusTree.update((n) => n + 1);
  }
  search = signal("");
  history = signal<Commit[]>([]);
  // 索引和可见历史窗口一起替换，不保留已淘汰页的提交对象。
  private positions = new Map<string, number>();
  historyIndex(sha?: string) {
    this.history();
    return sha ? (this.positions.get(sha) ?? -1) : -1;
  }
  private clearRows() {
    this.positions.clear();
    this.history.set([]);
  }
  more = signal(false);
  start = signal(0);
  historyReset = signal(0);
  scrollAnchor = signal<{ sha: string } | null>(null);
  private pages: Commit[][] = [];
  graphSeed = signal(emptyBoundary());
  private boundaries = new Map<number, GraphBoundary>();
  private resetGraph() {
    this.graphSeed.set(emptyBoundary());
    this.boundaries.clear();
  }
  private windowOptions = settings().performance;
  historyTotal = signal<number | null>(null);
  exactSha = signal("");
  stepVersion(delta: number) {
    if (!this.fileScope() || this.busy().includes("History")) return;
    const i = this.historyIndex(this.selected()?.sha);
    const next = this.history()[i < 0 ? 0 : i + delta];
    if (next) {
      this.select(next);
      this.target.set({ sha: next.sha });
    } else if (i >= 0)
      this.loadHistory({
        direction: delta > 0 ? "older" : "newer",
        stepFrom: this.selected()?.sha,
      });
  }
  loadHistory(request: HistoryRequest = {}) {
    const { direction, restore, stepFrom, focusRevision, visible } = request;
    const append = direction === "older",
      newer = direction === "newer";
    const refreshTop = visible?.sha;
    if (append && (!this.more() || this.busy().includes("History"))) return;
    if (newer && (!this.start() || this.busy().includes("History"))) return;
    if (!newer && !append) {
      this.exactSha.set("");
      this.cancel("History count");
      this.historyTotal.set(null);
      this.more.set(false);
      if (!request.locateSha && !restore?.sha && !refreshTop)
        this.historyReset.update((value) => value + 1);
    }
    // 同一次翻页序列沿用原来的页长；只有重新加载第一页才切换到新配置。
    const options = append || newer ? this.windowOptions : settings().performance;
    const { pageSize, pages: limit } = options;
    const start = newer
      ? this.start() - pageSize
      : append
        ? this.start() + this.pages.length * pageSize
        : 0;
    const query = {
      exclusive: this.exclusive(),
      file: this.fileScope(),
      options: this.options(),
      text: this.search(),
      branches: this.branches(),
      authors: this.authors(),
    };
    if (!append && !newer) this.displayed = query;
    void this.read(
      "History",
      (git) => readHistoryPage(git, query, pageSize, start, request),
      ({ offset, page, target }) => {
        if (target && !focusRevision && this.target()?.sha !== target.sha) return;
        if (target) {
          if (focusRevision) this.target.set({ sha: target.sha });
          this.selected.set(target);
        }
        this.windowOptions = options;
        // 按页偏移，避免最后一页不足整页时向前翻页出现缺口。
        const pages = newer
          ? [page.rows, ...this.pages]
          : append
            ? [...this.pages, page.rows]
            : [page.rows];
        const trimmed = pages.length > limit;
        // 首屏的 stash 也会占用列。淘汰顶部页时只保存仍在延伸的父 SHA，不保留旧行。
        if (!append && !newer) {
          // 原页未变时保留页首正在延伸的线路，避免深页刷新后所有颜色和列号从头分配。
          const samePage =
            refreshTop &&
            offset === this.start() &&
            page.rows.length === this.pages[0]?.length &&
            page.rows.every((r, i) => r.sha === this.pages[0][i].sha);
          if (!samePage) this.resetGraph();
        } else if (newer) this.graphSeed.set(this.boundaries.get(offset) ?? emptyBoundary());
        else if (trimmed && canShowHistoryGraph(query)) {
          const prefix =
            !this.start() &&
            !query.exclusive &&
            !query.branches.length &&
            !Object.values(query.options).some(Boolean)
              ? this.stashes().map((s) => ({
                  sha: stashRowKey(s),
                  parents: s.parent ? [s.parent] : [],
                }))
              : [];
          const seed = emptyBoundary();
          graph([...prefix, ...pages[0]], 0, this.graphSeed(), seed, query.options.firstParent);
          this.graphSeed.set(seed);
          if (seed.ids.length <= 1024) {
            this.boundaries.set(this.start() + pageSize, seed);
            if (this.boundaries.size > 16)
              this.boundaries.delete(this.boundaries.keys().next().value!);
          }
        }
        this.pages = newer ? pages.slice(0, limit) : pages.slice(-limit);
        this.start.set(append ? this.start() + (trimmed ? pageSize : 0) : offset);
        const items = new Map<string, number>(),
          rows: Commit[] = [];
        for (const page of this.pages)
          for (const row of page) {
            const index = items.get(row.sha) ?? rows.length;
            items.set(row.sha, index);
            rows[index] = row;
          }
        this.positions = items;
        const stillHere = this.historyTop === refreshTop;
        this.history.set(rows);
        if (refreshTop && stillHere) {
          if (items.has(refreshTop)) this.scrollAnchor.set({ sha: refreshTop });
          else this.historyReset.update((n) => n + 1);
        }
        if (this.firstHistory) {
          this.firstHistory = false;
          diagnostic("history.ready", { ms: Date.now() - this.openedAt });
        }
        if (restore) {
          if (target) {
            const selection =
              restore.picked?.flatMap((sha) => rows[items.get(sha) ?? -1] ?? []) ?? [];
            // 翻页或改写可能使部分提交不可见，不能把残缺集合误作原有比较。
            this.anchor = restore.anchor && items.has(restore.anchor) ? restore.anchor : target.sha;
            this.picked.set(
              restore.tab !== "Commit"
                ? []
                : selection.length === restore.picked?.length
                  ? selection
                  : [target],
            );
            this.range.set(restore.range ?? null);
            this.tree.set(!!restore.tree);
            if (restore.tab === "Commit") this.showTab("Commit", restore);
          }
          const top = restore.top && items.has(restore.top) ? restore.top : "";
          if (top || target) this.target.set({ sha: target?.sha ?? top, full: restore.full, top });
          if (restore.tab === "Changes" && !this.active()) this.restoreChange(restore);
        }
        if (focusRevision && target && this.tab() === "Commit") this.showTab("Commit");
        this.more.set(newer ? trimmed || this.more() : page.more);
        // 翻页期间用户可能已选中另一行，不能用迟到的相邻版本覆盖新选择。
        if (stepFrom && this.fileScope() && this.selected()?.sha === stepFrom) {
          const adjacent = newer ? page.rows.at(-1) : page.rows[0];
          if (adjacent) {
            this.select(adjacent);
            this.target.set({ sha: adjacent.sha });
          }
        }
        if (!append && !newer) {
          this.exactSha.set((offset ? undefined : page.pinned) ?? "");
          if (!page.more) this.historyTotal.set(offset + items.size);
          else
            void this.read(
              "History count",
              (git) => historyCount(git, query, page.pinned),
              (count) => this.historyTotal.set(count),
            );
        }
      },
    );
  }
  picked = signal<Commit[]>([]);
  tree = signal(false);
  range = signal<Range | null>(null);
  private comparisonOrigin?: Visit;
  compare(range: Range | null) {
    if (!range && this.comparisonOrigin) {
      const back = this.comparisonOrigin;
      this.remember();
      this.comparisonOrigin = undefined;
      this.openVisit(back);
      return;
    }
    if (range && !this.range() && !this.exclusive()) this.comparisonOrigin = this.visit();
    const previous = this.visit(),
      file = this.active();
    this.remember();
    const old = this.range();
    // 交换比较方向后重命名文件的目标路径变为原来的源路径。不同补丁不沿用块序号。
    const swapped =
      range && old && old.from?.sha === range.to?.sha && old.to?.sha === range.from?.sha;
    const path = swapped && file?.status === "R" ? file.oldPath : file?.path;
    this.tree.set(false);
    this.range.set(range);
    this.showTab("Commit", { ...previous, path, hunk: undefined });
  }
  compareBranch(range: Range) {
    const endpoint = range.to ?? range.from;
    if (!endpoint) return;
    if (!this.exclusive() && !this.range()) this.comparisonOrigin = this.visit();
    this.remember();
    this.openVisit({
      comparisonOrigin: this.comparisonOrigin,
      query: { text: "" },
      sha: endpoint.sha,
      range,
      tab: "Commit",
    });
  }
  compareBase() {
    const range = this.range();
    if (range)
      void this.read(
        "Merge base",
        (git) => fromBase(git, range),
        (value) => {
          if (this.range() === range && this.tab() === "Commit") this.compare(value);
        },
      );
  }
  private anchor = "";
  selectedStash = signal<Stash | null>(null);
  detail = signal<{ body: string; files: Change[]; groups?: Group[] }>({ body: "", files: [] });
  // 只在已有 Diff 的连续提交切换期间保留面板位置。
  holdDiff = signal(false);
  showTab(tab: string, restore?: Visit) {
    this.holdDiff.set(
      tab === "Commit" &&
        (settings().git.openCommitDiff || !!restore?.path || !!this.selected()?.historicalPath) &&
        !this.tree() &&
        (!!this.active() || (this.holdDiff() && this.busy().includes("Details"))),
    );
    const previous = this.tab();
    if (tab !== previous) {
      this.focusTree.set(0);
      if (previous === "Changes") {
        const active = this.active();
        this.previousChange =
          active && active.source !== "conflict"
            ? {
                path: active.path,
                source: active.source,
                listSlice: active.listSlice,
                hunk: this.diffHunk,
                expanded: this.expandedDiff(),
              }
            : undefined;
      }
      this.resumeFile = "";
      transition();
      if (tab === "Commit") this.beforeCommit = previous;
      if (previous === "Files") {
        this.editorOrigin = null;
        this.lastEditor = this.editorPath();
        this.editorPath.set(null);
        this.quickFile.set(false);
        this.cancel("Working files");
        this.workingFiles.set([]);
      }
    }
    this.tab.set(tab);
    if (tab === "Files" && previous !== tab) {
      this.loadWorkingFiles();
      this.editorPath.set(this.lastEditor);
    }
    this.cancel("Children");
    this.cancel("Merge base");
    this.cancel("Details");
    this.showFile(null);
    this.detail.set({ body: "", files: [] });
    const c = this.selected();
    const selected = this.picked();
    const stash = this.selectedStash();
    if (tab === "Commit" && stash) {
      void this.read(
        "Details",
        (git) => stashFiles(git, stash),
        ({ tip, groups }) => {
          this.selected.set({ ...tip, title: stash.title });
          const files = groups.flatMap((group) => group.files);
          this.detail.set({ body: "", files, groups });
          if (settings().git.openCommitDiff)
            this.showFile(files.find((f) => !f.binary) ?? files[0] ?? null);
        },
      );
      return;
    }
    if (tab === "Commit" && c && this.tree()) {
      void this.read(
        "Details",
        (git) => snapshot(git, c),
        (value) => {
          this.detail.set(value);
          if (restore?.path)
            this.showFile(value.files.find((f) => f.path === restore.path) ?? null);
        },
      );
      return;
    }
    const range = this.range();
    if (tab === "Commit" && c)
      void this.read(
        "Details",
        (git) =>
          range
            ? rangeDetails(git, range)
            : selected.length > 1
              ? combined(git, selected)
              : details(git, c),
        (value) => {
          this.detail.set(value);
          const historical =
            c.historicalPath && value.files.find((f) => f.path === c.historicalPath);
          const file = value.files.find((f) => f.path === restore?.path);
          this.showFile(
            file ||
              historical ||
              (settings().git.openCommitDiff
                ? firstTextFile(value.files) || value.files[0]
                : null) ||
              null,
            !!file && !!restore?.expanded,
          );
          if (file && restore?.hunk !== undefined) this.restoreHunk.set(restore.hunk);
        },
      );
  }
  selectStash(stash: Stash, row: Commit) {
    this.target.set(null);
    this.anchor = "";
    this.picked.set([]);
    this.tree.set(false);
    this.range.set(null);
    this.selectedStash.set(stash);
    this.selected.set({ ...row, sha: stash.oid });
    this.sidebar.set(true);
    this.showTab("Commit");
  }
  select(c: Commit, mods?: { platform: boolean; shift: boolean }) {
    if (
      !mods?.platform &&
      !mods?.shift &&
      (this.tab() !== "Commit" ||
        this.selected()?.sha !== c.sha ||
        this.picked().length > 1 ||
        this.range() ||
        this.tree())
    )
      this.remember();
    this.selectedStash.set(null);
    this.target.set(null);
    const all = this.history();
    const start = mods?.shift ? this.historyIndex(this.anchor) : -1;
    const end = mods?.shift ? this.historyIndex(c.sha) : -1;
    let selected = [c];
    if (mods?.shift && start >= 0 && end >= 0) {
      selected = all.slice(Math.min(start, end), Math.max(start, end) + 1);
    } else {
      this.anchor = c.sha;
      if (mods?.platform) {
        const ids = new Set(this.picked().map((row) => row.sha));
        if (ids.has(c.sha)) ids.delete(c.sha);
        else ids.add(c.sha);
        selected = all.filter((row) => ids.has(row.sha));
      }
    }
    this.tree.set(false);
    this.range.set(null);
    this.picked.set(selected);
    this.selected.set(selected.find((row) => row.sha === c.sha) ?? selected[0] ?? null);
    if (!selected.length) return this.leaveCommit();
    this.sidebar.set(true);
    this.showTab("Commit");
  }
  locate(ref: Ref) {
    if (this.reflog()) this.showReflog(false);
    this.remember();
    this.selectedStash.set(null);
    this.filtering.set(false);
    this.anchor = "";
    this.picked.set([]);
    this.tree.set(false);
    this.range.set(null);
    this.full.set(false);
    this.showTab("Branches");
    this.target.set({ ...ref });
    const filtered = this.search() || this.filtered() || this.fileScope();
    const row =
      filtered || this.busy().includes("History")
        ? undefined
        : this.history()[this.historyIndex(ref.sha)];
    this.selected.set(row ?? null);
    if (!row) {
      this.fileScope.set(null);
      this.exclusive.set(undefined);
      this.options.set({});
      this.branches.set([]);
      this.authors.set([]);
      this.search.set("");
      this.loadHistory({ locateSha: ref.sha });
    }
  }
  lists = signal(defaults());
  private appliedPaths: string[] = [];
  historyMerge = signal<{ plan: HistoryMerge; index: number } | null>(null);
  closeHistoryMerge() {
    const state = this.historyMerge();
    if (!state) return;
    for (const conflict of state.plan.conflicts) this.mergeDrafts.delete(conflict.file.path);
    this.historyMerge.set(null);
    this.draftVersion.update((n) => n + 1);
  }
  resolveHistory(text: string) {
    const state = this.historyMerge();
    if (!state || this.writing()) return;
    const { plan, index } = state;
    let patch: string;
    try {
      patch = resolvedPatch(plan.conflicts[index], text);
    } catch (error) {
      this.setError("Write", String(error));
      return;
    }
    const next = { ...plan, patches: [...plan.patches, patch] };
    if (index + 1 < plan.conflicts.length) {
      this.historyMerge.set({ plan: next, index: index + 1 });
      return;
    }
    return this.write(
      plan.request.action,
      async (git) => {
        if (plan.paths.some((path) => this.fileDrafts.has(path))) throw Error("Unsaved file draft");
        this.appliedPaths = await finishHistoryMerge(git, next);
        this.closeHistoryMerge();
      },
      true,
    );
  }
  applySelected(request: HistoryPatch) {
    if (this.pending()) return;
    return this.write(
      request.action,
      async (git) => {
        if (
          request.files.some(
            (f) => this.fileDrafts.has(f.path) || (f.oldPath && this.fileDrafts.has(f.oldPath)),
          )
        )
          throw Error("Unsaved file draft");
        const result = await applyHistoryPatch(git, request);
        if (!Array.isArray(result)) return result;
        this.appliedPaths = result;
      },
      true,
    );
  }
  moveFiles(paths: string[], id: string, state = this.lists()) {
    if (this.writing() || state.staging || (id && !state.lists.some((list) => list.id === id)))
      return;
    const owners = new Map(state.assignments);
    const requested = new Set(paths);
    for (const file of this.files()) {
      if (file.source === "conflict" || !requested.has(file.path)) continue;
      if (id) owners.set(file.path, id);
      else if (file.source === "untracked") owners.delete(file.path);
    }
    this.updateLists({
      ...state,
      assignments: [...owners],
      hunks: state.hunks?.filter(
        (a) =>
          !requested.has(a.path) ||
          a.branch !== (this.commitState()?.branch || this.commitState()?.head),
      ),
    });
  }
  updateLists(state: ReturnType<typeof defaults>) {
    const owners = new Map(state.assignments);
    const valid = new Set(state.lists.map((l) => l.id));
    const hunks = state.hunks?.filter((a) => valid.has(a.list)) ?? [];
    const updated = new Map<string, Split>();
    for (const [path, split] of this.splits()) {
      const entries = hunks.filter(
        (a) =>
          a.path === path && a.branch === (this.commitState()?.branch || this.commitState()?.head),
      );
      if (entries.length)
        updated.set(
          path,
          partition(split.preview, split.context, owners.get(path) ?? state.active, entries).split,
        );
    }
    this.splits.set(updated);
    this.lists.set(reconcile({ ...state, hunks }, this.files()));
    this.persist();
  }
  // 临时查看真实索引时冻结本仓库的勾选。快照只在会话中有效，返回时先验证再显示。
  private pausedPlan: CommitPlan | null = null;
  setMode(staging: boolean) {
    if (this.writing() || this.busy().includes("Changes")) return;
    if (staging === this.lists().staging) return;
    if (staging)
      this.pausedPlan = this.checked().size && this.commitState() ? this.planCommit("") : null;
    this.checkFiles(new Set());
    this.lists.set({ ...this.lists(), staging });
    this.persist();
    this.refresh("changes");
  }
  private persist() {
    void saveLists(this.repo.root, this.lists()).catch(() =>
      this.errors.update((old) => ({ ...old, Storage: "Could not save changelists" })),
    );
  }
  groups(): Group[] {
    const names = {
      conflict: "Conflicts",
      work: "Changes",
      untracked: "Untracked Files",
    };
    const state = this.lists();
    if (!state.staging) {
      const owners = new Map(state.assignments);
      const conflicts: Change[] = [],
        untracked: Change[] = [];
      const lists = state.lists.map((list) => ({
        listId: list.id,
        active: state.active === list.id,
        custom: list.id !== "default",
        title: list.title,
        files: [] as Change[],
      }));
      const buckets = new Map(state.lists.map((list, i) => [list.id, lists[i].files]));
      for (const file of this.files()) {
        if (file.source === "conflict") conflicts.push(file);
        else if (file.source === "untracked" && !owners.has(file.path)) untracked.push(file);
        else if (this.splits().has(file.path)) {
          for (const [list, counts] of splitCounts(this.splits().get(file.path)!))
            buckets.get(list)?.push({ ...file, listSlice: list, ...counts });
        } else if (file.source !== "commit")
          buckets.get(owners.get(file.path) ?? "default")?.push(file);
      }
      return [
        { title: names.conflict, files: conflicts },
        ...lists,
        { title: names.untracked, files: untracked },
      ];
    }
    const tracked = new Map<string, Change>();
    const index = new Map(
      this.files()
        .filter((f) => f.source === "index")
        .map((f) => [f.path, f]),
    );
    for (const file of this.files())
      if (file.source === "work" || (file.source === "untracked" && index.has(file.path))) {
        const staged = index.get(file.path);
        tracked.set(
          file.path,
          staged && !file.binary && !staged.binary
            ? {
                ...file,
                added:
                  file.added === undefined && staged.added === undefined
                    ? undefined
                    : (file.added ?? 0) + (staged.added ?? 0),
                deleted:
                  file.deleted === undefined && staged.deleted === undefined
                    ? undefined
                    : (file.deleted ?? 0) + (staged.deleted ?? 0),
              }
            : file,
        );
      } else if (file.source === "index" && !tracked.has(file.path)) tracked.set(file.path, file);
    return [
      { title: names.conflict, files: this.files().filter((f) => f.source === "conflict") },
      { title: names.work, files: [...tracked.values()] },
      {
        title: names.untracked,
        files: this.files().filter((f) => f.source === "untracked" && !index.has(f.path)),
      },
    ];
  }
  expandedDiff = signal(false);
  diffOptions = codeStyle;
  reading = signal(false);
  full = signal(false);
  revisionDialog = signal<{
    apply: (sha: string, path: string, label: string, from?: NonNullable<Range["from"]>) => void;
    path?: string;
    source?: string;
  } | null>(null);
  compareRevisions(source = "HEAD") {
    if (this.writing()) return;
    this.dialog.set(null);
    this.revisionDialog.set({
      source,
      apply: (sha, _, label, from) => {
        if (from && !this.writing())
          this.compareBranch({
            from,
            to: { sha, label },
          });
      },
    });
  }
  askRevision(apply: (sha: string, path: string, label: string) => void, path?: string) {
    if (!this.writing()) this.revisionDialog.set({ apply, path });
  }
  // 文件版本比较先解析目标提交，确认后才切换到差异页面。
  private openVersion(file: Change, revision: Commit, mode: string) {
    if (mode !== "Compare with Commit…") {
      this.version.set({ file, revision, mode });
      return;
    }
    this.askRevision((target, path, targetLabel) => {
      if (
        this.disposed ||
        this.writing() ||
        (file.range
          ? file.range !== this.range()
          : (file.revision ?? this.selected())?.sha !== revision.sha)
      )
        return;
      this.version.set({ file, revision, mode, target, targetLabel, targetPath: path });
    }, file.path);
  }
  version = signal<{
    cursor?: { line: number; text: string };
    file: Change;
    revision: Commit;
    mode: string;
    target?: string;
    targetPath?: string;
    targetLabel?: string;
  } | null>(null);
  inspectVersion(file: Change, mode: string) {
    if (file.range) {
      if (!file.range.to || this.writing()) return;
      const sha = file.range.to.sha;
      void this.read(
        "Compare source",
        (git) => commitById(git, sha),
        (revision) => {
          if (revision && file.range === this.range() && !this.writing())
            this.openVersion(file, revision, mode);
        },
      );
      return;
    }
    const revision = file.revision ?? this.selected();
    if (revision && file.source === "commit" && !this.writing())
      this.openVersion(file, revision, mode);
  }
  compareLocal(file: Change, mode: string, fromTree = false) {
    // 文件树和编辑器可在 Files 面板直接追溯，异步返回时保留原面板和编辑位置。
    const tab = this.tab();
    const editor = this.editorPath();
    const cursor = mode === "Annotate with Git Blame" ? this.blameCursor?.(file.path) : undefined;
    const current = () =>
      fromTree
        ? this.tab() === tab &&
          ((tab === "Changes" && !this.active()) ||
            (tab === "Files" && mode === "Annotate with Git Blame" && this.editorPath() === editor))
        : file === this.active();
    const head = this.headSha();
    if (!head || !current() || this.writing()) return;
    void this.read(
      "Compare source",
      (git) => commitById(git, head),
      (revision) => {
        if (revision && current() && !this.writing())
          this.version.set({
            cursor,
            file:
              mode === "Annotate with Git Blame" && file.oldPath
                ? { ...file, path: file.oldPath }
                : file,
            revision,
            mode,
          });
      },
    );
  }
  preview = signal<Preview>({});
  stagingDiff = signal<string | null>(null);
  otherDiff = signal<{ file: Change; preview: Preview; error?: string } | null>(null);
  showFile(file: Change | null, expanded = false, zoom = -1, compareConflict = false) {
    if (this.disposed) return;
    if (file !== this.revealChange()) this.revealChange.set(null);
    this.restoreHunk.set(null);
    this.diffHunk = undefined;
    this.compareConflict.set(compareConflict);
    if (file?.source === "conflict") this.lastConflict = file.path;
    const stable = !!file && this.lists().staging && ["index", "work"].includes(file.source);
    this.cancel("Staging Diff");
    if (!stable || file.path !== this.active()?.path) this.stagingDiff.set(null);
    this.cancel("Compare source");
    this.version.set(null);
    this.expandedDiff.set(expanded);
    // 切换文件或刷新同一补丁时保持面板静止。
    if (!!file !== !!this.active() && !this.holdDiff()) transition();
    if (file) this.holdDiff.set(false);
    this.cancel("Diff");
    this.cancel("Other Diff");
    this.otherDiff.set(null);
    this.preview.set({});
    if (!file) this.full.set(false);
    else if (!this.active()) this.full.set(this.diffOptions().diffOverHistory);
    this.active.set(file);
    if (file) {
      const revision = file.revision ?? this.selected();
      const { context, ignore } = this.diffOptions();
      if (stable)
        void this.readPreview(
          "Staging Diff",
          async (git) => {
            const head =
              this.commitState()?.head ??
              (await git.run(["rev-parse", "--verify", "HEAD"]).catch(() => ""));
            const baseline =
              head.trim() ||
              (await git.run(["hash-object", "-t", "tree", "--stdin"], { input: "" })).trim();
            const result = await diff(
              git,
              { ...file, source: "work", baseline },
              revision,
              expanded ? 2097152 : context,
              ignore,
            );
            return result.patch ?? (result.message === "No text changes" ? "" : null);
          },
          (patch) => this.stagingDiff.set(patch),
        );
      const load = async (git: Git, row: Change) => {
        if (row.source === "conflict") return conflictPreview(git, row);
        const image = await imagePreview(git, row, revision, zoom);
        if (image) return image;
        const result = row.object
          ? await contents(git, row)
          : await diff(git, row, revision, expanded ? 2097152 : context, ignore);
        return result.message === "Binary file"
          ? binaryDetails(git, row, revision).catch(() => result)
          : result;
      };
      if (this.lists().staging && ["index", "work", "untracked"].includes(file.source)) {
        const other = this.files().find(
          (row) =>
            row.path === file.path &&
            (file.source === "index"
              ? row.source === "work" || row.source === "untracked"
              : row.source === "index"),
        );
        if (other) {
          this.otherDiff.set({ file: other, preview: {} });
          void this.readPreview(
            "Other Diff",
            async (git) => {
              try {
                return { file: other, preview: await load(git, other) };
              } catch (error) {
                return { file: other, preview: {}, error: String(error) };
              }
            },
            (data) => this.otherDiff.set(data),
          );
        }
      }
      void this.readPreview<Preview>(
        "Diff",
        (git) => load(git, file),
        (data) => {
          const id = identity(file);
          const selection = this.parts().get(id);
          // 展开或忽略空白会改变补丁形状，只有相同设置的常规预览能判定旧勾选过期。
          if (
            !expanded &&
            !ignore &&
            selection?.context === context &&
            selection.preview !== data.patch
          )
            this.setPart(id);
          this.preview.set(data);
        },
      );
    }
  }
  // 激活窗口的延迟刷新遇到手动全量刷新时合并；遇到局部写入则在写入完成后补全。
  activationPending = signal(false);
  refresh(scope: "all" | "changes" = "all") {
    if (this.disposed || this.writing()) return;
    const full = scope === "all" || this.activationPending() || !!this.historyAfterWrite;
    if (full) this.activationPending.set(false);
    this.discard.set([]);
    this.loadWorkingFiles();
    const focus = this.historyAfterWrite;
    this.historyAfterWrite = "";
    if (focus) this.clearHistoryNavigation();
    if (full) {
      if (this.reflog()) this.reflogRefresh.update((n) => n + 1);
      const top = this.historyTop;
      const index = this.historyIndex(top);
      const preserve = !focus && index >= 0 && (this.start() > 0 || index > 0);
      this.loadHistory({
        focusRevision: focus,
        visible: preserve ? { sha: top, position: this.start() + index } : undefined,
      });
    }
    // 固定版本比较不随 HEAD 漂移。工作区一端必须使用刷新的磁盘状态。
    const range = this.range();
    if (range && (!range.from || !range.to) && this.tab() === "Commit")
      this.showTab("Commit", this.visit());
    this.refreshChanges();
    if (full) this.refreshReferences();
  }
  private refreshChanges() {
    this.cancel("Statistics");
    this.commitState.set(null);
    void this.read(
      "Changes",
      async (git) => {
        const [raw, lists, state] = await Promise.all([
          changes(git),
          loadLists(this.repo.root, settings().git.staging),
          commitState(git),
        ]);
        const rows = lists.staging ? raw : await workingChanges(git, raw, state.head);
        const splits = new Map<string, Split>();
        const branch = state.branch || state.head;
        const dropped: string[] = [];
        if (!lists.staging && lists.hunks?.length) {
          const saved = lists.hunks;
          lists.hunks = saved.filter((a) => a.branch !== branch);
          const owners = new Map(reconcile(lists, rows).assignments);
          const context = this.diffOptions().context;
          for (const file of rows) {
            const entries = saved.filter(
              (a) =>
                a.branch === branch &&
                (a.path === file.path || (file.status === "R" && a.path === file.oldPath)),
            );
            if (!entries.length) continue;
            if (file.status === "R" || file.source === "conflict") {
              lists.hunks.push(...entries.map((a) => ({ ...a, path: file.path })));
              continue;
            }
            if (file.status !== "M" || file.source !== "work") {
              dropped.push(file.path);
              continue;
            }
            try {
              const preview = (await diff(git, file, null, context)).patch;
              if (!preview) throw Error();
              const { kept, split } = partition(
                preview,
                context,
                owners.get(file.path) ?? lists.active,
                entries,
              );
              if (kept.length) {
                splits.set(file.path, split);
                lists.hunks.push(...kept);
              }
              if (kept.length < entries.length && !this.committedPaths.has(file.path))
                dropped.push(file.path);
            } catch {
              lists.hunks.push(...entries);
              dropped.push(file.path);
            }
          }
        }
        const resume = lists.staging ? null : this.pausedPlan;
        const parts = resume?.parts ?? this.parts();
        const stale = new Set<string>();
        if (resume) {
          const present = new Set(rows.map(identity));
          // 跨分支或 HEAD 变化时，同路径可能属于另一个任务。索引改变也需要重新确认提交范围。
          const changed =
            resume.state.head !== state.head ||
            resume.state.branch !== state.branch ||
            resume.state.staged !== state.staged;
          for (const file of resume.files)
            if (changed || !present.has(identity(file))) stale.add(identity(file));
        }
        // 钩子或外部编辑可能改变补丁。丢弃失效的部分选择，不能把它升级为整文件勾选。
        if (parts.size) {
          const absent = new Set(parts.keys());
          for (const f of rows) {
            absent.delete(identity(f));
            const id = identity(f),
              part = parts.get(id);
            if (
              part &&
              !stale.has(id) &&
              (await diff(git, f, null, part.context).catch(() => null))?.patch !== part.preview
            )
              stale.add(id);
          }
          for (const id of absent) stale.add(id);
        }
        const counts = {
          total: new Set(raw.map((file) => file.path)).size,
          untracked: raw.filter((file) => file.source === "untracked").length,
          conflicts: raw.filter((file) => file.source === "conflict").length,
        };
        return [rows, lists, state, stale, counts, resume, splits, dropped] as const;
      },
      ([rows, lists, state, stale, counts, resume, splits, dropped]) => {
        const priorOrder = this.fileNavigationOrder();
        this.committedPaths.clear();
        this.splits.set(splits);
        if (dropped.length)
          this.setError(
            "Changelist",
            t("Unmatched changes returned to the file changelist.") +
              " " +
              dropped.slice(0, 5).join(", "),
          );
        this.changeCount.set(counts);
        this.commitState.set(state);
        // 补丁新增文件仍是未跟踪状态，和拖入活动列表一样只记录归属。
        if (this.appliedPaths.length && !lists.staging) {
          const owners = new Map(lists.assignments);
          for (const path of this.appliedPaths) owners.set(path, lists.active);
          lists.assignments = [...owners];
        }
        this.appliedPaths = [];
        this.lists.set(reconcile(lists, rows));
        this.persist();
        const completed = this.resolvedPath;
        this.resolvedPath = "";
        const previous = this.files();
        if (completed || this.resolvedFiles().size) {
          const resolved = new Set(this.resolvedFiles());
          if (completed) resolved.add(completed);
          let conflicts = false;
          for (const row of rows)
            if (row.source === "conflict") {
              conflicts = true;
              resolved.delete(row.path);
            }
          this.resolvedFiles.set(conflicts || this.pending() ? resolved : new Set<string>());
        }
        this.files.set(rows);
        if (this.firstChanges) {
          this.firstChanges = false;
          diagnostic("workspace.ready", { ms: Date.now() - this.openedAt });
        }
        if (this.mergeDrafts.size) {
          const unresolved = new Set(
            rows.filter((f) => f.source === "conflict").map((f) => f.path),
          );
          for (const c of this.historyMerge()?.plan.conflicts ?? []) unresolved.add(c.file.path);
          for (const key of this.mergeDrafts.keys())
            if (!unresolved.has(key)) this.mergeDrafts.delete(key);
        }
        if (resume) {
          this.pausedPlan = null;
          this.parts.set(new Map([...resume.parts].filter(([id]) => !stale.has(id))));
          this.checked.set(new Set(resume.files.map(identity).filter((id) => !stale.has(id))));
        }
        const kept = new Set(
          this.included()
            .map(identity)
            .filter((id) => !stale.has(id)),
        );
        for (const file of rows) {
          if (file.status !== "R" || !file.oldPath) continue;
          const old = file.source + ":" + file.oldPath;
          if (this.checked().has(old) && !this.parts().has(old) && !kept.has(old))
            kept.add(identity(file));
        }
        this.checkFiles(kept);
        // 后台刷新不能默许更小的提交范围。只有用户重新勾选才能替换旧计划。
        if (stale.size) {
          const paths = rows.filter((f) => stale.has(identity(f))).map((f) => f.path);
          this.invalidSelection.set(paths[0] ?? "");
          this.setError(
            "Selection",
            "File changed. Select changes again." +
              (paths.length ? "\n" + paths.slice(0, 5).join("\n") : ""),
          );
        }
        const active = this.active();
        let next: Change | undefined;
        if (this.resumeFile && !active && this.tab() === "Changes")
          next = rows.find((f) => f.source !== "conflict" && identity(f) === this.resumeFile);
        this.resumeFile = "";
        if (completed && active?.source === "conflict" && active.path === completed) {
          const remaining = new Map(
            rows.filter((f) => f.source === "conflict").map((f) => [f.path, f]),
          );
          const index = previous.findIndex((f) => f.source === "conflict" && f.path === completed);
          const target = previous
            .slice(index + 1)
            .find((f) => f.source === "conflict" && remaining.has(f.path));
          next = target ? remaining.get(target.path) : remaining.values().next().value;
        }
        if (next) this.showFile(next);
        else if (active && active.source !== "commit") {
          const order = priorOrder;
          let file =
            nextChange(active, order.length ? order : previous, rows, lists.staging) ?? null;
          if (file && active.listSlice && splits.get(file.path)?.groups.has(active.listSlice))
            file = { ...file, listSlice: active.listSlice };
          if (file && file.path !== active.path) this.revealChange.set(file);
          const same = file && identity(file) === identity(active);
          const hunk = same ? this.diffHunk : undefined;
          this.showFile(
            file,
            !!(same || lists.staging) && this.expandedDiff(),
            -1,
            !!same && this.compareConflict(),
          );
          if (hunk !== undefined) this.restoreHunk.set(hunk);
        }
        if (rows.length)
          void this.read(
            "Statistics",
            (git) => statistics(git, rows),
            (files) => this.files.set(files),
          );
      },
    );
  }
  private refreshReferences() {
    void this.read("Stash", stashHistory, (rows) => {
      this.stashes.set(rows);
      const selected = this.selectedStash();
      if (selected) {
        const match =
          rows.find((row) => row.index === selected.index && row.oid === selected.oid) ??
          rows.find((row) => row.oid === selected.oid);
        if (match) this.selectedStash.set(match);
        else {
          this.selectedStash.set(null);
          this.selected.set(null);
          if (this.tab() === "Commit") this.leaveCommit();
        }
      }
      this.stash.set(rows[0] ?? null);
      this.recoveryStash.set(rows.find((row) => row.title.includes(": Auto · ")) ?? null);
    });
    void this.read("Operation", pending, (state) => {
      const old = this.pending();
      if (old?.kind !== state?.kind || old?.head !== state?.head || old?.target !== state?.target)
        this.resolvedFiles.set(new Set<string>());
      this.pending.set(state);
    });
    void this.read("Remotes", remotes, (value) => this.remotes.set(value));
    void this.read("Branches", references, (value) => {
      const undo = this.undo();
      if (undo && (undo.sha !== value.sha || undo.head !== value.head)) {
        this.restoring.set(false);
        this.undo.set(null);
      }
      this.head.set(value.head);
      this.headSha.set(value.sha ?? "");
      this.refs.set(value.refs);
      void this.rememberBranch();
    });
  }
}
