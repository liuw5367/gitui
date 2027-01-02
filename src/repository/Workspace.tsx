import { Modal, ModalBody, ModalHeading, ModalFooter } from "../ui/Dialog";
import { TerminalPanel } from "./TerminalPanel";
import { Separator } from "nsh-ui";
import { Menu } from "nsh/desktop";
import { openExternalFile } from "../ui/files/ExternalFileActions";
import { trackingCounts } from "../git/refs";
import { ConflictReview } from "./ConflictReview";
import { openDirectory } from "../reveal";
import { FileDialog } from "./WorkingFileActions";
import { t } from "../settings/i18n";
import { MergeViewer } from "./MergeViewer";
import { ActionPicker } from "./ActionPicker";
import { openSearchMode } from "./SearchModes";
import { SearchPalette } from "./SearchPalette";
import { command } from "../settings/commands";
import { FeedbackContext } from "../ui/Feedback";
import { shortcut, shortcutLabel } from "../settings/shortcuts";
import { TagDetails } from "./TagDetails";
import { LinkedDialog } from "./Linked";
import { RemoteDialog } from "./RemotePanel";
import { RepositorySearch } from "./RepositorySearch";
import { QuickFile, recentFirst } from "./QuickFile";
import { FileEditor, type EditorTools } from "./FileEditor";
import { DraftPrompt } from "./DraftPrompt";
import { UndoCommit } from "./UndoCommit";
import { RevisionDialog } from "./RevisionDialog";
import { MoveList } from "./MoveList";
import { StashConfirmation } from "./StashManager";
import { RewriteDialog, RestoreDialog } from "./RewriteDialog";
import { Recovery } from "./Recovery";
import { SyncMenu, SyncDialog } from "./Sync";
import { BranchDialog } from "./BranchPicker";
import { OutputLog } from "./OutputLog";
import { ErrorDialog } from "./Errors";
import { Viewer } from "./Viewer";
import { Filters } from "./Filters";
import { VersionView } from "./VersionView";
import { cleanup, effect, keymap, lifecycle, signal, untracked, View } from "nsh";
import { colors, glyph, layout, transition } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { beforeExit } from "../settings/storage";
import { OperationStatus } from "../ui/OperationStatus";
import { Icon } from "../ui/Icon";
import type { Workbench } from "./workbench";
import { splitPreference } from "../ui/split";
import { Panel, sidebarStyle, WorkspaceNavigation } from "./Panel";

function toolbarStyle() {
  return {
    height: layout.toolbar,
    paddingLeft: layout.repositoryLeft,
    paddingRight: layout.titleBarRight,
    backgroundColor: colors().toolbar,
    borderBottomWidth: 1,
    borderColor: colors().line,
  };
}

// 仓库身份确认前只复用布局，不创建会发起 Git 操作的工作台。
export function OpeningWorkspace(p: { name: string; cancel: () => void }) {
  const slow = signal(false);
  const timer = setTimeout(() => slow.set(true), 500);
  cleanup(() => clearTimeout(timer));
  return (
    <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
      <View
        desktop={{ windowDrag: true }}
        accessibilityLabel="Startup title bar"
        class="flex-row items-center gap-2"
        style={toolbarStyle()}
      >
        <Icon name="FolderGit2" color={colors().accent} size={glyph.repository} />
        <Label text={p.name} bold grow />
        <If when={slow() && !!p.name}>
          <View desktop={{ windowDrag: false }} class="flex-row gap-2 items-center">
            <Label text={t("Opening repository…")} tone="muted" />
            <Button compact label="Cancel" action={p.cancel} />
          </View>
        </If>
      </View>
      <View class="flex-row flex-1">
        <View class="pb-2" style={sidebarStyle(layout.sidebar)}>
          <WorkspaceNavigation value="Changes" inactive change={() => {}} />
        </View>
        <View style={{ width: 1, backgroundColor: colors().line }} />
      </View>
    </View>
  );
}

export function Workspace(p: {
  openLinked: (path: string) => void;
  w: Workbench;
  settings: (page?: string) => void;
  switcher: () => void;
  picking: boolean;
  onWriting: (value: boolean) => void;
}) {
  const width = signal(1160);
  const repositoryWidth = signal(150);
  const narrow = () => width() < 920;
  const sidebar = splitPreference("layout.sidebar", layout.sidebar, 264, 480);
  const panelWidth = () => Math.min(sidebar.value(), Math.max(264, width() - 482));
  let origin = 0;
  const tools: EditorTools = signal<null | (() => import("nsh/types").JSX.Element)>(null);
  const output = signal<"console" | "terminal" | null>(null);
  const terminalRoot = signal("");
  const switchTerminal = signal(false);
  let terminalControl:
    | { focus: () => void; restart: () => void; running: () => boolean }
    | undefined;
  function openTerminal() {
    const root = p.w.repo.root;
    if (terminalRoot() && terminalRoot() !== root) {
      if (terminalControl?.running()) {
        switchTerminal.set(true);
        return;
      }
      replaceTerminal();
      return;
    }
    terminalRoot.set(root);
    output.set("terminal");
    terminalControl?.focus();
  }
  function replaceTerminal() {
    switchTerminal.set(false);
    terminalRoot.set(p.w.repo.root);
    output.set("terminal");
    terminalControl?.restart();
  }
  let refreshTimer: number | undefined;
  function refreshAfterShell() {
    clearTimeout(refreshTimer);
    const w = p.w;
    if (w.repo.root !== terminalRoot()) return;
    refreshTimer = setTimeout(() => {
      if (p.w === w && !w.writing()) w.refresh();
    }, 250);
  }
  cleanup(() => clearTimeout(refreshTimer));
  const maximized = signal(false);
  const contentHeight = signal(0);
  const contentWidth = signal(0);
  const paletteCompact = signal(false);
  const paletteMode = () => (p.w.actionChoices() ? "Commands" : p.w.quickFile() ? "Files" : "Text");
  const consoleSize = splitPreference("layout.consoleHeight", 0, 120, 4096);
  const heightLimit = () => Math.max(0, Math.min(contentHeight() * 0.7, contentHeight() - 160));
  const consoleHeight = () =>
    Math.min(
      heightLimit(),
      consoleSize.value() || Math.max(120, Math.round(contentHeight() * 0.3)),
    );
  let dragStart = 0;
  effect(() => {
    if (!output()) maximized.set(false);
  });
  const errorsOpen = signal(false);
  const draftPrompt = signal<{ paths: string[]; message: string; proceed: () => void } | null>(
    null,
  );
  effect(() => {
    p.w.promptOpen.set(!!draftPrompt() || errorsOpen() || switchTerminal());
  });
  // 关闭标签页或编辑页前确认未保存草稿；没有受影响文件时直接执行。
  function guardDrafts(paths: string[], message: string, proceed: () => void) {
    const dirty = [...new Set(paths)].filter((path) => p.w.fileDrafts.has(path));
    if (!dirty.length) {
      proceed();
      return;
    }
    if (p.w.writing() || draftPrompt()) return;
    p.w.rememberFocus();
    draftPrompt.set({ paths: dirty, message, proceed });
  }
  function closeEditor() {
    if (p.w.writing() || p.w.editorPath() === null) return;
    guardDrafts([...p.w.fileDrafts.keys()], "Save changes before closing?", () =>
      p.w.closeEditor(),
    );
  }
  // 工作台会话独立销毁，只有历史列表跨仓库保持挂载。
  return (
    <View
      class="flex-1"
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={{ backgroundColor: colors().canvas }}
    >
      <Each of={[p.w]}>
        {(item) => (
          <SessionToolbar
            tools={tools}
            w={item()}
            settings={p.settings}
            picking={p.picking}
            switcher={p.switcher}
            onWriting={p.onWriting}
            narrow={narrow()}
            measure={(v) => repositoryWidth.set(v)}
            output={output}
            terminal={openTerminal}
            restoreContent={() => maximized.set(false)}
            errorsOpen={errorsOpen}
            closeEditor={closeEditor}
          />
        )}
      </Each>
      <View class="flex-row flex-1">
        <Each of={[p.w]}>
          {(item) => (
            <If when={item().sidebar() && !item().reading()}>
              <Panel openLinked={p.openLinked} w={item()} width={panelWidth()} />
              <View
                accessibilityLabel="Resize sidebar"
                class="items-center hover:bg-black/5 dark:hover:bg-white/10"
                hitSlop={{ left: 3, right: 3 }}
                style={{ width: 1, cursor: "col-resize" }}
                onTouchStart={(e) => {
                  sidebar.begin();
                  origin = panelWidth() - e.pageX;
                }}
                onTouchMove={(e) =>
                  sidebar.move(Math.min(width() - 482, Math.round(origin + e.pageX)))
                }
                onTouchEnd={() => sidebar.save()}
              >
                <View class="flex-1" style={{ width: 1, backgroundColor: colors().line }} />
              </View>
            </If>
          )}
        </Each>
        <View
          class="flex-1 overflow-hidden"
          onLayout={(e) => {
            contentHeight.set(e.bounds.size.height);
            contentWidth.set(e.bounds.size.width);
          }}
        >
          <View class="flex-1 overflow-hidden" style={{ display: maximized() ? "none" : "flex" }}>
            <View class="flex-1" style={{ display: p.w.editorPath() === null ? "flex" : "none" }}>
              <Viewer w={p.w} />
            </View>
            <Each of={[p.w]}>
              {(item) => (
                <If when={item().editorPath() !== null}>
                  <FileEditor w={item()} tools={tools} close={closeEditor} guard={guardDrafts} />
                </If>
              )}
            </Each>
            <Each of={p.w.version() ? [p.w.version()!] : []}>
              {(item) => <VersionView w={p.w} request={item()} />}
            </Each>
          </View>
          <View
            testID={output() === "console" ? "output-log" : "bottom-panel"}
            class="flex-col"
            style={{
              display: output() ? "flex" : "none",
              height: maximized() ? contentHeight() : consoleHeight(),
            }}
          >
            <If when={!maximized()}>
              <View
                testID="bottom-panel-divider"
                accessibilityLabel={
                  output() === "terminal" ? "Resize Terminal" : "Resize Git Console"
                }
                hitSlop={{ top: 3, bottom: 3 }}
                style={{ height: 1, flexShrink: 0, cursor: "row-resize" }}
                onTouchStart={(e) => {
                  consoleSize.begin();
                  dragStart = consoleHeight() + e.pageY;
                }}
                onTouchMove={(e) =>
                  consoleSize.move(Math.min(heightLimit(), Math.round(dragStart - e.pageY)))
                }
                onTouchEnd={() => consoleSize.save()}
              >
                <View style={{ height: 1, backgroundColor: colors().line }} />
              </View>
            </If>
            <If when={terminalRoot()}>
              <TerminalPanel
                root={terminalRoot()}
                bind={(control) => {
                  terminalControl = control;
                }}
                refresh={refreshAfterShell}
                visible={output() === "terminal"}
                maximized={maximized()}
                resize={() => maximized.set(!maximized())}
                close={() => {
                  output.set(null);
                  refreshAfterShell();
                  terminalRoot.set("");
                }}
              />
            </If>
            <If when={output() === "console"}>
              <OutputLog
                w={p.w}
                close={() => output.set(null)}
                maximized={maximized()}
                resize={() => maximized.set(!maximized())}
              />
            </If>
          </View>
        </View>
      </View>
      <If when={switchTerminal()}>
        <Modal
          label={t("Switch terminal repository")}
          width={460}
          close={() => switchTerminal.set(false)}
        >
          <ModalHeading icon="SquareTerminal" text={t("Switch terminal repository")} />
          <ModalBody>
            <Label wrap text={t("End this terminal and its tasks?")} />
            <Label wrap text={terminalRoot() + " → " + p.w.repo.root} />
          </ModalBody>
          <ModalFooter class="flex-row justify-end gap-2">
            <Button dialog label="Cancel" action={() => switchTerminal.set(false)} />
            <Button
              dialog
              tone="negative"
              dialogKey="enter"
              label="Switch Terminal"
              action={replaceTerminal}
            />
          </ModalFooter>
        </Modal>
      </If>
      <Each of={[p.w]}>
        {(item) => {
          const w = item();
          return (
            <>
              {/* 筛选弹层覆盖整个窗口，点击工具栏、侧栏等外部区域也能关闭。 */}
              <If when={w.filtering()}>
                <View class="absolute inset-0" onPress={() => w.filtering.set(false)} />
                <Filters
                  w={w}
                  width={contentWidth()}
                  height={contentHeight()}
                  close={() => w.filtering.set(false)}
                />
              </If>
              <If when={w.conflictReview()}>
                <ConflictReview w={w} />
              </If>
              <If when={w.moveDialog()}>{(req) => <MoveList w={w} request={req()} />}</If>
              <If when={!!w.actionChoices() || w.searchOpen() || w.quickFile()}>
                <SearchPalette
                  mode={paletteMode()}
                  w={w}
                  compact={paletteCompact}
                  change={(mode, query) => openSearchMode(w, mode, query)}
                >
                  <If when={w.actionChoices()}>
                    {(rows) => (
                      <ActionPicker
                        initialQuery={w.paletteQuery}
                        ranked
                        label="Find Action"
                        rows={rows()}
                        close={() => {
                          w.actionChoices.set(null);
                          w.restoreFocus();
                        }}
                        onQuery={(query) => {
                          w.paletteQuery = query;
                        }}
                      />
                    )}
                  </If>
                  <If when={w.searchOpen()}>
                    <RepositorySearch initialQuery={w.paletteQuery} w={w} />
                  </If>
                  <If when={w.quickFile()}>
                    <QuickFile
                      initialQuery={w.paletteQuery}
                      loading={w.busy().includes("Working files")}
                      error={w.errors()["Working files"]}
                      retry={() => w.loadWorkingFiles()}
                      files={recentFirst(w.workingFiles(), w.recentFiles())}
                      recent={w.recentFiles()}
                      open={(file, line) => {
                        w.closeQuickFile();
                        if (w.files().some((f) => f.path === file.path && f.source === "conflict"))
                          w.showInChanges(file.path);
                        else w.openEditor(file.path, line);
                      }}
                      close={() => {
                        w.closeQuickFile();
                        w.restoreFocus();
                      }}
                      onQuery={(query) => {
                        w.paletteQuery = query;
                      }}
                    />
                  </If>
                </SearchPalette>
              </If>
              <If when={w.stashAction()}>{(req) => <StashConfirmation w={w} request={req()} />}</If>
              <SyncDialog w={w} />
              <If when={w.tagDetails()}>{(tag) => <TagDetails w={w} tag={tag()} />}</If>
              <If when={w.linkedDialog()}>
                {(request) => <LinkedDialog w={w} request={request()} />}
              </If>
              <If when={w.remoteDialog()}>
                {(request) => <RemoteDialog w={w} request={request()} />}
              </If>
              <BranchDialog
                w={w}
                left={Math.min(width() - 336, layout.repositoryLeft + repositoryWidth() + 17)}
              />
              <RestoreDialog w={w} />
              <If when={w.historyMerge()}>
                <HistoryResolution w={w} />
              </If>
              <If when={w.rewrite()}>{(req) => <RewriteDialog w={w} request={req()} />}</If>
              <If when={errorsOpen()}>
                <ErrorDialog
                  tools={() => p.settings("Tools")}
                  console={() => output.set("console")}
                  w={w}
                  close={() => errorsOpen.set(false)}
                />
              </If>
            </>
          );
        }}
      </Each>
      <If when={p.w.undoTarget()}>{(target) => <UndoCommit w={p.w} target={target()} />}</If>
      <If when={p.w.revisionDialog()}>
        {(request) => <RevisionDialog w={p.w} request={request()} />}
      </If>
      <If when={p.w.fileRequest()}>
        {(request) => <FileDialog w={p.w} request={request()} guard={guardDrafts} />}
      </If>
      <If when={draftPrompt()}>
        {(request) => (
          <DraftPrompt
            w={p.w}
            paths={request().paths}
            message={request().message}
            cancel={() => {
              draftPrompt.set(null);
              p.w.restoreFocus();
            }}
            proceed={() => {
              const run = request().proceed;
              draftPrompt.set(null);
              run();
            }}
          />
        )}
      </If>
    </View>
  );
}

function SessionToolbar(
  p: Omit<Parameters<typeof Workspace>[0], "openLinked"> & {
    tools: EditorTools;
    narrow: boolean;
    measure: (width: number) => void;
    restoreContent: () => void;
    terminal: () => void;
    output: ReturnType<typeof signal<"console" | "terminal" | null>>;
    errorsOpen: ReturnType<typeof signal<boolean>>;
    closeEditor: () => void;
  },
) {
  const w = p.w;
  const output = p.output;
  const errorsOpen = p.errorsOpen;
  // 关闭仅隐藏本次会话中的提醒，保留 Git 储藏及其内容。
  const dismissedStashes = signal(new Set<string>());
  output.set(null);
  errorsOpen.set(false);
  effect(() => {
    p.onWriting(!!w.writing());
  });
  cleanup(beforeExit(() => w.saveWorkspace()));
  cleanup(() => w.dispose());
  const failed = () => w.pendingErrors().length > 0;
  const refreshing = () => w.busy().some((key) => ["Changes", "Branches", "History"].includes(key));
  const refresh = () => {
    if (!refreshing()) w.refresh();
  };
  async function openRepository(terminal = false) {
    try {
      await openDirectory(w.repo.root, terminal);
    } catch (error) {
      w.errors.update((old) => ({ ...old, Open: String(error) }));
    }
  }
  const readable = () => !!w.active() || !!w.editorPath();
  function toggleReading() {
    transition();
    if (!w.reading()) {
      output.set(null);
      p.restoreContent();
    }
    w.reading.set(!w.reading());
  }
  effect(() => {
    if (!readable()) w.reading.set(false);
  });
  shortcut("reading", toggleReading, undefined, () => ready(true) && readable());
  function sidebar() {
    if (w.reading()) {
      w.reading.set(false);
      w.sidebar.set(true);
      return;
    }
    transition();
    w.sidebar.set(!w.sidebar());
  }
  function branch() {
    if (ready(true) && !w.pending()) {
      w.rememberFocus();
      w.dialog.set("picker");
    }
  }
  function toggleOutput() {
    output.set(output() === "console" ? null : "console");
  }
  function panel(tab: string) {
    w.reading.set(false);
    w.sidebar.set(true);
    if (tab === "Commit") w.showTab(tab);
    else w.activatePanel(tab, true);
  }
  const notify = FeedbackContext();
  let mounted = true;
  cleanup(() => {
    mounted = false;
  });
  effect(() => {
    const text = w.notice();
    if (!text) return;
    // 通知内部会读取提示状态；不追踪它，避免提示关闭后旧通知被重新显示。
    untracked(() => {
      const operation = w.operations()[0];
      if (!operation || operation.state !== "Succeeded" || text !== operation.label + " succeeded")
        return notify(text, "success", 4000);
      const undo = operation.label === "Commit" ? w.lastCreated : null;
      const stash = operation.label === "Save stash";
      const branch = w.head();
      const fileUndo = w.fileUndo;
      if (fileUndo)
        return notify(text, "success", 15000, {
          label: t("Undo"),
          run: () => {
            if (
              !mounted ||
              !ready(true) ||
              w.fileUndo !== fileUndo ||
              w.operations()[0]?.id !== operation.id
            )
              return;
            void w.write("Undo", fileUndo.run, true);
          },
        });
      notify(text, "success", 4000, {
        label: undo ? "Undo Last Commit" : stash ? "Show Stashes" : "Operation details",
        run: () => {
          // 通知可能跨越切库或下一次操作。只定位发出通知的记录，不重放命令。
          if (!mounted || !ready(true) || w.operations()[0]?.id !== operation.id) return;
          if (undo) {
            w.undoTarget.set(undo);
            return;
          }
          if (stash && branch === w.head()) {
            panel("Branches");
            w.revealStashes.update((n) => n + 1);
          } else {
            w.consoleTarget.set(operation.id);
            output.set("console");
          }
        },
      });
    });
    const timer = setTimeout(() => {
      if (w.notice() === text) w.notice.set("");
    }, 4000);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (errorsOpen() && !w.pendingErrors().length) errorsOpen.set(false);
  });
  const stashBusy = () => !!w.writing() || w.busy().includes("Changes");
  function stash() {
    if (!ready() || stashBusy()) return;
    if (w.errors().Changes) return notify(w.errors().Changes, "error");
    if (w.pending() || w.files().some((f) => f.source === "conflict"))
      return notify("Resolve conflicts or finish the Git operation first", "warning");
    if (!w.files().length) return notify("No changes to stash", "warning");
    w.stashAction.set({ action: "Save" });
  }
  function ready(navigation = false) {
    return !p.picking && w.canNavigate() && (navigation || w.editorPath() === null);
  }
  const available = () => ready();
  command(
    "openRepoFolder",
    () => void openRepository(),
    () => ready(true),
  );
  command("openRepoTerminal", p.terminal, () => ready(true));
  command(
    "openExternalTerminal",
    () => void openRepository(true),
    () => ready(true),
  );
  const diskPath = () => {
    const file = w.active();
    return (
      w.editorPath() ??
      (file && file.source !== "commit" && !file.submodule && file.status !== "D"
        ? file.path
        : undefined)
    );
  };
  command(
    "revealFile",
    () => {
      const path = diskPath();
      if (path)
        void openExternalFile(w.repo.root, path, true).catch((error) =>
          notify(String(error), "error"),
        );
    },
    () => ready(true) && !!diskPath(),
  );
  const branchReady = () => available() && !w.pending() && !!w.headSha();
  function showReflog() {
    p.restoreContent();
    w.showReflog(true);
  }
  shortcut("reflog", showReflog, undefined, branchReady);
  command(
    "compareRevisions",
    () => w.compareRevisions(),
    () => ready(true) && !!w.headSha(),
  );
  command("stash", stash, () => available() && !stashBusy());
  command(
    "stashes",
    () => {
      panel("Branches");
      w.revealStashes.update((n) => n + 1);
    },
    available,
  );
  command(
    "create",
    () => w.request("Create", { kind: "Commit", name: w.head(), sha: w.headSha(), current: false }),
    branchReady,
  );
  const target = () =>
    w.tab() === "Branches" ? w.refs().find((r) => r.full === w.target()?.full) : undefined;
  for (const id of ["merge", "rebase"] as const)
    command(
      id,
      () => {
        const ref = target();
        if (ref) w.request(id === "merge" ? "Merge" : "Rebase", ref);
      },
      () =>
        branchReady() &&
        !!w.current() &&
        !!target() &&
        !target()?.current &&
        target()?.kind !== "Tags",
    );
  // 搜索结果由回车触发，改写历史前始终显示操作目标和确认界面。
  const historyCommands = {
    pick: "Cherry-pick",
    revertCommit: "Revert",
    resetSoft: "Reset soft",
    resetMixed: "Reset mixed",
    resetHard: "Reset hard",
  } as const;
  for (const id of Object.keys(historyCommands) as (keyof typeof historyCommands)[]) {
    command(
      id,
      () => {
        const c = w.selected();
        if (c)
          w.request(
            historyCommands[id],
            { kind: "Commit", name: c.title, sha: c.sha, current: false },
            undefined,
            true,
          );
      },
      () =>
        branchReady() &&
        !!w.selected() &&
        !w.selectedStash() &&
        !w.range() &&
        w.historyIndex(w.selected()?.sha) >= 0 &&
        (id === "pick" || (!!w.current() && w.picked().length <= 1)),
    );
  }
  function bind(id: Parameters<typeof shortcut>[0], run: () => void) {
    const navigation = ["changes", "branches", "sidebar", "snapshot"].includes(id);
    shortcut(id, run, navigation ? undefined : { when: "notEditing" }, () => ready(navigation));
  }
  shortcut("refresh", refresh, undefined, () => ready(true) && !refreshing());
  function quick() {
    if (!ready(true)) return;
    w.rememberFocus();
    openSearchMode(w, "Files");
  }
  shortcut(
    "findAction",
    () => {
      w.rememberFocus();
      openSearchMode(w, "Commands");
    },
    undefined,
    () => ready(true),
  );
  shortcut(
    "reopenTab",
    () => {
      const path = w.lastClosed();
      if (path) w.openEditor(path);
    },
    undefined,
    () => ready(true) && !!w.lastClosed(),
  );
  shortcut(
    "recentTab",
    () => {
      const others = w.editorTabs().filter((f) => f.path !== w.editorPath());
      const path = w.recentFiles().find((p) => others.some((f) => f.path === p)) ?? others[0]?.path;
      if (path) {
        if (w.temporaryTab() === path) w.previewFile(path);
        else w.openEditor(path);
      }
    },
    undefined,
    () => ready(true) && !!w.editorPath() && w.editorTabs().length > 1,
  );
  shortcut(
    "repositorySearch",
    () => {
      w.rememberFocus();
      openSearchMode(w, "Text");
    },
    undefined,
    () => ready(true),
  );
  shortcut("quickFile", quick, undefined, () => ready(true));
  shortcut(
    "files",
    () => panel("Files"),
    undefined,
    () => ready(true),
  );
  const detailTarget = () => w.history().find((c) => c.sha === w.selected()?.sha) ?? w.history()[0];
  shortcut(
    "details",
    () => {
      const commit = detailTarget();
      if (commit) {
        w.sidebar.set(true);
        w.select(commit);
      }
    },
    undefined,
    () => ready(true) && !w.reflog() && !!detailTarget() && w.tab() !== "Commit",
  );
  const historyVisible = () =>
    ready(true) && (w.reflog() || !w.fileScope()) && !w.full() && !w.reading();
  function searchHistory() {
    p.restoreContent();
    if (w.editorPath() !== null) w.switchPanel("Changes");
    w.focusSearch.update((n) => n + 1);
  }
  // 编辑器会先消费 ⌘L，跨面板命令需优先于编辑器，同时保留菜单和操作搜索入口。
  command("searchHistory", searchHistory, historyVisible, "always");
  shortcut("searchHistory", searchHistory, { when: "always", overFocused: true }, historyVisible);
  // 编辑器保留本地查找，跨面板搜索继续使用可配置的搜索提交快捷键。
  effect(() => {
    if (!historyVisible() || w.editorPath() !== null || w.diffFocused()) return;
    return keymap.bind("mod+f", searchHistory);
  });
  for (const next of [false, true]) {
    shortcut(
      next ? "historyForward" : "historyBack",
      () => w.travel(next),
      { when: "notEditing" },
      () =>
        ready(true) &&
        !w.reflog() &&
        !w.busy().includes("History") &&
        (next ? w.trail.forward() : w.trail.back()),
    );
  }
  bind("sidebar", sidebar);
  shortcut("switchBranch", branch, { when: "notEditing" }, () => ready(true) && !w.pending());
  shortcut(
    "previousBranch",
    () => w.switchPreviousBranch(),
    { when: "notEditing" },
    () => ready(true) && !!w.previousBranch(),
  );
  function toggleTerminal() {
    if (output() === "terminal") output.set(null);
    else p.terminal();
  }
  shortcut("terminal", toggleTerminal, { when: "always" }, () => ready(true));
  bind("activity", toggleOutput);
  bind("changes", () => panel("Changes"));
  bind("branches", () => panel("Branches"));
  bind("snapshot", () => panel("Files"));
  cleanup(
    keymap.bind(
      "escape",
      () => {
        if (p.picking) return;
        else if (
          errorsOpen() ||
          w.stashAction() ||
          w.restoring() ||
          w.rewrite() ||
          w.tagDetails() ||
          w.linkedDialog() ||
          w.remoteDialog() ||
          w.syncDialog() ||
          w.dialog()
        )
          return;
        else if (
          w.promptOpen() ||
          w.fileRequest() ||
          w.historyMerge() ||
          w.searchOpen() ||
          w.undoTarget() ||
          w.revisionDialog()
        )
          return;
        else if (w.version()) w.version.set(null);
        else if (w.conflictReview() || w.moveDialog() || w.actionChoices()) return;
        else if (w.quickFile()) w.closeQuickFile();
        else if (w.discard().length) w.discard.set([]);
        else if (w.filtering()) {
          transition();
          w.filtering.set(false);
        } else if (output() === "terminal") return;
        else if (output()) output.set(null);
        else if (w.reading()) toggleReading();
        else if (w.full()) {
          transition();
          w.full.set(false);
        } else if (w.tab() === "Commit") w.leaveCommit();
        else if (w.editorPath() !== null) p.closeEditor();
      },
      { passThrough: true },
    ),
  );
  let active = lifecycle() === "active";
  effect(() => {
    const next = lifecycle() === "active";
    if (!active && next) w.activationPending.set(true);
    if (!next) w.activationPending.set(false);
    active = next;
  });
  effect(() => {
    if (!w.activationPending() || refreshing() || !ready(true)) return;
    const timer = setTimeout(refresh, 200);
    return () => clearTimeout(timer);
  });
  w.refresh();
  return (
    <>
      <View
        desktop={{ windowDrag: true }}
        accessibilityLabel="Repository title bar"
        class="flex-row items-center gap-1"
        style={toolbarStyle()}
      >
        <If when={w.reading()}>
          <View desktop={{ windowDrag: false }}>
            <Button
              compact
              label="Exit focus reading"
              icon="Minimize2"
              shortcut={shortcutLabel("reading")}
              action={toggleReading}
            />
          </View>
        </If>
        <View
          desktop={{ windowDrag: false }}
          role="button"
          accessibilityLabel="Switch repository"
          tooltip={<Hint label="Switch repository" shortcut={shortcutLabel("switcher")} />}
          onLayout={(e) => p.measure(e.bounds.size.width)}
          onPress={p.switcher}
          onContextMenu={(e) => {
            if (!ready(true)) return;
            void Menu.popup(
              [
                { label: t("Open repository path"), onSelect: () => void openRepository() },
                { label: t("Open in Terminal"), onSelect: p.terminal },
                {
                  label: t("Open in External Terminal"),
                  onSelect: () => void openRepository(true),
                },
                { type: "separator" },
                { label: "Reflog", disabled: !branchReady(), onSelect: showReflog },
              ],
              e.pagePosition,
            ).catch((error) => w.errors.update((old) => ({ ...old, Open: String(error) })));
          }}
          style={{ maxWidth: p.narrow ? 150 : 260 }}
          class="flex-row items-center gap-2 rounded-md h-8 px-2 hover:bg-foreground/5 dark:hover:bg-foreground/10"
        >
          <Icon name="FolderGit2" color={colors().accent} size={glyph.repository} />
          <Label text={w.repo.name} bold />
          <Icon name="ChevronDown" size={13} color={colors().muted} />
        </View>
        <Separator orientation="vertical" class="mx-1 h-4 self-center" />
        <View class="flex-row items-center gap-2 flex-1">
          <View
            desktop={{ windowDrag: false }}
            role="button"
            accessibilityLabel="Switch branch"
            tooltip={<Hint label="Switch branch" shortcut={shortcutLabel("switchBranch")} />}
            class="flex-row items-center gap-1 px-1 h-8 rounded-md hover:bg-foreground/5 dark:hover:bg-foreground/10"
            style={{ flexShrink: 1 }}
            onPress={branch}
          >
            <Icon name="GitBranch" color={colors().muted} size={glyph.small} />
            <Label text={w.head()} />
            <Icon name="ChevronDown" size={12} color={colors().muted} />
          </View>
          <If when={!p.narrow && !w.writing() ? w.current()?.tracking : undefined}>
            {(tracking) => {
              const counts = () => trackingCounts(tracking());
              return (
                <View class="flex-row items-center gap-1">
                  <If when={counts().ahead}>
                    {(ahead) => <Label text={ahead() + "↑"} tone="positive" size="small" />}
                  </If>
                  <If when={counts().behind}>
                    {(behind) => <Label text={behind() + "↓"} tone="negative" size="small" />}
                  </If>
                  <If when={!counts().ahead && !counts().behind}>
                    <Label text={tracking()} tone="muted" size="small" />
                  </If>
                </View>
              );
            }}
          </If>
        </View>
        <View desktop={{ windowDrag: false }} class="flex-row items-center gap-1">
          <If when={w.writing()}>
            {(label) => (
              <OperationStatus
                label={label()}
                narrow={p.narrow}
                cancel={w.transfer() ? () => w.transfer()?.cancel() : undefined}
              />
            )}
          </If>
          <If when={failed()}>
            <Button
              label="View errors"
              icon="CircleAlert"
              compact
              tone="negative"
              action={() => {
                errorsOpen.set(true);
              }}
            />
          </If>
          <If when={w.tab() === "Files"}>
            <Button
              compact
              icon="FileSearch"
              label="Quick open"
              shortcut={shortcutLabel("quickFile")}
              action={quick}
            />
          </If>
          <If when={w.editorPath() === null}>
            <SyncMenu w={w} available={available} />
            <Button
              label="Stash changes…"
              icon="Archive"
              compact
              disabled={stashBusy()}
              action={stash}
            />
            <Button
              label={refreshing() ? "Refreshing…" : "Refresh"}
              icon="RefreshCw"
              compact
              loading={refreshing()}
              disabled={refreshing() || !!w.writing()}
              action={refresh}
            />
            <Button
              label="Terminal"
              icon="SquareTerminal"
              compact
              selected={output() === "terminal"}
              shortcut={shortcutLabel("terminal")}
              action={toggleTerminal}
            />
            <Button
              label="Git Console"
              shortcut={shortcutLabel("activity")}
              icon="RotateCcwClock"
              compact
              selected={output() === "console"}
              action={toggleOutput}
            />
            <Button
              label="Settings"
              shortcut={shortcutLabel("settings")}
              compact
              icon="Settings2"
              disabled={!!w.writing()}
              action={p.settings}
            />
          </If>
          <If when={p.tools()}>
            {(component) => {
              const Tools = component();
              return <Tools />;
            }}
          </If>
        </View>
      </View>
      <Recovery w={w} />
      <If
        when={
          !w.pending() && !w.files().some((f) => f.source === "conflict") ? w.recoveryStash() : null
        }
      >
        {(entry) => (
          <If when={!dismissedStashes().has(entry().oid)}>
            <View
              class="flex-row items-center gap-2 px-3 py-1"
              style={{
                backgroundColor: colors().chip,
                borderBottomWidth: 1,
                borderBottomColor: colors().line,
              }}
            >
              <Label text={"Saved edits · " + entry().title} tone="modified" grow />
              <Button
                label="Review stash"
                disabled={!!w.writing()}
                action={() => w.locateStash(entry())}
              />
              <Button
                compact
                icon="X"
                label="Dismiss"
                action={() => dismissedStashes.update((ids) => new Set([...ids, entry().oid]))}
              />
            </View>
          </If>
        )}
      </If>
    </>
  );
}

function HistoryResolution(p: { w: Workbench }) {
  const w = p.w;
  const discard = signal(false);
  const state = () => w.historyMerge()!;
  return (
    <View class="absolute inset-0 p-2 gap-2" style={{ backgroundColor: colors().canvas }}>
      <View class="flex-row items-center gap-2 px-2">
        <Label
          bold
          text={
            t(state().plan.request.action) + " · " + state().plan.request.commit.sha.slice(0, 8)
          }
        />
        <Label text={state().index + 1 + " / " + state().plan.conflicts.length} tone="muted" />
        <View class="flex-1" />
        <If
          when={discard()}
          else={<Button label="Cancel" disabled={!!w.writing()} action={() => discard.set(true)} />}
        >
          <Button label="Continue editing" action={() => discard.set(false)} />
          <Button
            tone="negative"
            label="Discard results"
            disabled={!!w.writing()}
            action={() => w.closeHistoryMerge()}
          />
        </If>
      </View>
      <If when={w.errors().Write}>
        <Label tone="negative" text={w.errors().Write} />
      </If>
      <Each of={[state().plan.conflicts[state().index]]} key={(c) => c.file.path}>
        {(item) => <MergeViewer w={w} conflict={item()} source={item().merge} />}
      </Each>
    </View>
  );
}
