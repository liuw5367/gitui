import type { SyncRequest } from "../git/sync";
import type { GroupCheck } from "../ui/files/FileTree";
import { commitOptions } from "./Sync";
import { commitWarnings, ReviewWarnings, type Warning } from "../git/commitWarnings";
import { containingBranches } from "../git/refs";
import { splitPreference } from "../ui/split";
import type { TextareaRef } from "nsh-ui";
import { prefixes, commitPrefix, withPrefix } from "./commitPrefix";
import { ChangeStats } from "../ui/files/ChangeStats";
import { Icon } from "../ui/Icon";
import { parsePatch } from "../git/partial";
import { identity } from "../ui/files/tree";

import { MenuTrigger } from "../ui/MenuTrigger";
import { Check } from "../ui/Check";
import { command } from "../settings/commands";
import { CommitBar } from "../ui/CommitBar";
import { shortcut } from "../settings/shortcuts";
import { settings } from "../settings/store";
import { chinese, t } from "../settings/i18n";
import { commit, upstream } from "../git/write";
import { CommitMessage } from "../ui/CommitMessage";
import { Button, Label, Hint } from "../ui/Controls";
import { effect, untracked, cleanup, computed, View, signal } from "nsh";
import * as Storage from "../settings/storage";
import { colors } from "../design/theme";
import type { Workbench } from "./workbench";

// 目录、分组组成稳定键，快速切换时不能把迟到结果写给其他分组。
export function Draft(p: { w: Workbench; group: string; groupCheck: GroupCheck | null }) {
  const key = "draft.v1:" + JSON.stringify([p.w.repo.root, p.group]);
  const normal = signal("");
  const amendment = signal("");
  const amend = signal("");
  const amendBranch = signal("");
  const published = signal("");
  const originalTitle = signal("");
  const text = computed(() => (amend() ? amendment() : normal()));
  let input: TextareaRef | undefined;
  // 仅统计第一行的 Unicode 码点。推荐长度不影响提交和粘贴原文。
  const length = computed(() => Array.from(text().split("\n", 1)[0]).length);
  let dirty = false;
  let edited = false;
  let timer: number | undefined;
  let closed = false;
  function failed() {
    if (!closed) p.w.errors.update((old) => ({ ...old, Draft: "Draft storage unavailable" }));
  }
  let pendingSave = Promise.resolve();
  function flush() {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const save = normal() ? Storage.setItem(key, normal()) : Storage.removeItem(key);
    pendingSave = save;
    void save.catch(() => {
      if (save === pendingSave) dirty = true;
      failed();
    });
  }
  cleanup(
    Storage.beforeExit(() => {
      flush();
      return pendingSave;
    }),
  );
  const loaded = signal(false);
  void Storage.getItem(key)
    .then((value) => {
      if (closed || edited) return;
      if (value) normal.set(value);
      else if (settings().git.loadTemplate) loadTemplate();
    })
    .then(() => loaded.set(true))
    .catch(failed);
  cleanup(() => {
    flush();
    closed = true;
  });
  const height = splitPreference("layout.commitMessage", 64, 52, 168);
  const resizeHover = signal(false);
  const resizing = signal(false);
  let drag = 0;
  const recent = signal<string[]>([]);
  function useMessage(message?: string) {
    if (!message || w.writing()) return;
    edit(message);
    input?.focus();
  }
  void p.w.read(
    "Messages",
    async (git) => {
      if (!(await git.run(["rev-list", "--all", "--max-count=1"])).trim()) return [];
      // 只读取提交标题，正文不会随历史消息写回草稿。
      return (await git.run(["log", "--all", "-" + settings().git.recent, "-z", "--format=%s"]))
        .split("\0")
        .filter(Boolean);
    },
    (values) => {
      if (!closed) recent.update((old) => [...new Set([...old, ...values])]);
    },
  );
  function edit(value: string) {
    if (amend()) {
      amendment.set(value);
      return;
    }
    normal.set(value);
    edited = dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
  }
  const w = p.w;
  effect(() => {
    const message = w.recoveredMessage();
    if (!loaded() || !message || w.writing()) return;
    untracked(() => {
      w.recoveredMessage.set("");
      if (!normal() && !amend()) {
        edit(message);
        flush();
      } else recent.update((old) => [message, ...old.filter((x) => x !== message)]);
    });
  });
  const skip = signal(false);
  const draftFocused = signal(false);
  const restoreDraft = () => {
    if (!closed) input?.focus();
  };
  cleanup(() => {
    if (w.focusedControl === restoreDraft) w.focusedControl = undefined;
  });

  function loadTemplate() {
    if (amend() || w.writing() || w.busy().includes("Template")) return;
    const before = text();
    void w.read(
      "Template",
      (git) => git.messageTemplate(),
      (content) => {
        if (!closed && content?.trim() && !amend() && !w.writing() && !edited && !before && !text())
          normal.set(content);
      },
    );
  }
  function toggleAmend() {
    if (w.writing() || w.busy().includes("Amend")) return;
    if (amend()) {
      amend.set("");
      return;
    }
    const before = text();
    const initial = w.commitState();
    if (!initial) return;
    void w.read(
      "Amend",
      (git) => git.run(["log", "-1", "--format=%H%x00%B", "HEAD"]),
      (raw) => {
        if (closed || text() !== before) return;
        const [sha, body] = raw.split("\0");
        if (w.commitState() !== initial || initial.head !== sha) return;
        amendBranch.set(initial.branch);
        published.set("");
        // 仅读取本地远端跟踪引用，不发起网络请求，也不阻塞修订。
        if (w.refs().some((r) => r.kind === "Remotes"))
          void w.read(
            "Amend refs",
            (git) => containingBranches(git, sha),
            (refs) => {
              if (!closed && amend() === sha)
                published.set(refs.find((ref) => ref.startsWith("refs/remotes/"))?.slice(13) ?? "");
            },
          );
        originalTitle.set(body.split("\n")[0]);
        amend.set(sha);
        edit(body.trimEnd());
      },
    );
  }
  const included = computed(() => w.commitFiles());
  const totals = computed(() => {
    let added = 0,
      deleted = 0,
      partial = 0,
      known = true;
    for (const file of included()) {
      const part = w.parts().get(identity(file));
      if (part) {
        if (part.ids.size < part.total) partial++;
        for (const block of parsePatch(part.preview).blocks)
          for (const line of block.lines)
            if (part.ids.has(line.id)) {
              if (line.raw[0] === "+") added++;
              if (line.raw[0] === "-") deleted++;
            }
      } else {
        if (file.added === undefined && !file.binary) known = false;
        added += file.added ?? 0;
        deleted += file.deleted ?? 0;
      }
    }
    return { added, deleted, partial, known };
  });
  const staleAmend = () =>
    !!amend() &&
    !!w.commitState() &&
    (amend() !== w.commitState()?.head || amendBranch() !== w.commitState()?.branch);
  function reason(preview = false) {
    if (staleAmend())
      return chinese() ? "HEAD 已变化，请重新选择修订" : "HEAD changed. Select Amend again.";
    if (!w.commitState()) return chinese() ? "请先刷新更改" : "Refresh changes first";
    if (w.files().some((f) => f.source === "conflict"))
      return chinese() ? "请先解决冲突" : "Resolve conflicts first";
    if (w.pending())
      return chinese() ? "请先完成当前 Git 操作" : "Finish the current Git operation";
    if (
      preview
        ? w.writing()
        : !w.canNavigate() || w.busy().includes("Changes") || w.busy().includes("Amend")
    )
      return chinese() ? "请等待当前操作完成" : "Wait for the current operation";
    if (!amend() && !included().length)
      return w.lists().staging
        ? chinese()
          ? "请先暂存文件"
          : "Stage files first"
        : chinese()
          ? "请先勾选文件"
          : "Check files first";
    if (!preview && !text().trim()) return chinese() ? "请输入提交信息" : "Enter a commit message";
    return "";
  }
  const canReview = () => !reason(true);
  const disabled = () => !!reason();
  // 强推保存选择时的上游和租约，确认提交警告时也不能换成新的远端目标。
  type CommitSync = "push" | SyncRequest | null;
  const warning = signal<{ key: string; items: Warning[]; sync: CommitSync } | null>(null);
  function submit() {
    submitMode(null);
  }
  function submitMode(sync: CommitSync, acknowledged = "") {
    if (disabled()) return;
    const plan = w.planCommit(amend());
    const reviewed = w.reviewed();
    const message = text();
    flush();
    const target = amend(),
      bypass = skip();
    if (sync && (target || !w.current()?.remote)) return;
    const force = sync && sync !== "push" ? sync : null;
    void w.write(sync === "push" ? "Commit & Push" : target ? "Amend" : "Commit", async (git) => {
      w.writing.set(chinese() ? "正在准备提交…" : "Preparing commit…");
      const destination = sync ? await upstream(git) : null;
      if (
        force &&
        (!force.lease ||
          force.ref?.full !== destination?.branch ||
          force.remote !== destination?.remote ||
          force.ref?.destination !== destination?.to)
      )
        throw Error("Upstream changed. Review and retry.");
      await commit(git, plan, {
        message,
        skip: bypass,
        reviewed,
        inspectTree: async (tree) => {
          const items = await commitWarnings(git, plan.state.head, tree, w.fileDrafts);
          const key = JSON.stringify([
            tree,
            plan.state.head,
            plan.state.branch,
            target,
            sync,
            bypass,
            destination,
            items,
          ]);
          if (items.length && acknowledged !== key) {
            warning.set({ key, items, sync });
            throw new ReviewWarnings();
          }
          warning.set(null);
        },
        onCommit: () => w.writing.set(chinese() ? "正在创建提交…" : "Creating commit…"),
      });
      w.lastCreated = null;
      if (sync !== "push" && !target && plan.state.branch && plan.state.head) {
        const sha = await git.run(["rev-parse", "HEAD"]).catch(() => "");
        if (sha.trim()) w.lastCreated = { sha: sha.trim(), branch: plan.state.branch };
      }
      w.committedPaths = new Set(plan.files.map((file) => file.path));
      w.focusAfterWrite();
      const unchanged = text() === message;
      amend.set("");
      skip.set(false);
      if (!closed && unchanged) {
        if (!target && settings().git.clearMessage) {
          edit("");
          flush();
        }
        recent.update((old) =>
          [message.split("\n")[0], ...old.filter((m) => m !== message.split("\n")[0])].slice(
            0,
            settings().git.recent,
          ),
        );
      } else if (
        closed &&
        !target &&
        settings().git.clearMessage &&
        (await Storage.getItem(key).catch(() => null)) === message
      ) {
        await Storage.removeItem(key).catch(failed);
      }
      if (destination) {
        w.checkFiles(new Set());
        const sha = w.lastCreated?.sha ?? (await git.run(["rev-parse", "HEAD"])).trim();
        if (force) {
          // 引用列表将在写入完成后刷新，预览和源分支都必须指向刚创建的提交。
          const source = { ...force.ref!, sha };
          w.syncDialog.set({ ...force, sha, ref: source, source, forceInitially: true });
          return;
        }
        w.writing.set("Committed · pushing to " + destination.remote);
        await w.pushCreated(git, { target: destination, sha });
      }
    });
  }
  command(
    "commitPush",
    () => submitMode("push"),
    () => !disabled() && !amend() && !!w.current()?.remote,
  );
  shortcut("commit", submit, undefined, () => !disabled());
  shortcut("commit", submit, { when: "always", overFocused: true }, draftFocused);
  return (
    <View class="gap-1">
      <View class="flex-row items-center">
        <If when={w.lists().staging ? null : p.groupCheck}>
          {(group) => (
            <Check
              label=""
              name="Toggle active changelist"
              hint={
                chinese()
                  ? "勾选或取消当前变更列表中的匹配项"
                  : "Toggle matching files in active changelist"
              }
              checked={group().checked}
              disabled={group().disabled || !!w.writing() || w.busy().includes("Changes")}
              action={() => group().toggle()}
            />
          )}
        </If>
        <View
          role="button"
          accessibilityLabel="Commit preview"
          tooltip={<Hint label={reason(true) || t("Commit preview")} />}
          disabled={!canReview()}
          class="flex-1 flex-row items-center gap-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{ height: 24 }}
          onPress={() => {
            if (canReview()) w.review.set({ amend: amend(), message: text, edit });
          }}
        >
          <If when={!w.lists().staging && p.group !== "default"}>
            <View style={{ maxWidth: "35%" }}>
              <Label
                text={(w.lists().lists.find((l) => l.id === p.group)?.title ?? "") + " ·"}
                size="meta"
                tone="muted"
              />
            </View>
          </If>
          <Label
            grow
            size="meta"
            text={
              included().length +
              (w.lists().staging
                ? chinese()
                  ? " 项已暂存"
                  : " staged"
                : chinese()
                  ? " 项已纳入"
                  : " included") +
              (totals().partial
                ? " · " + totals().partial + (chinese() ? " 项部分" : " partial")
                : "")
            }
          />
          <If when={!!included().length && totals().known}>
            <ChangeStats summary added={totals().added} deleted={totals().deleted} />
          </If>
          <If when={canReview()}>
            <Icon name="GitCompare" color={colors().muted} size={14} />
          </If>
        </View>
        <MenuTrigger
          icon="Tag"
          small
          tone="muted"
          accessibilityLabel="Insert commit prefix"
          hint={chinese() ? "插入提交前缀" : "Insert commit prefix"}
          disabled={!!w.writing()}
          items={[
            ...prefixes.map(([id, en, zh]) => ({
              id,
              label: id + ": " + (chinese() ? zh : en),
              checked: commitPrefix(text())?.[1] === id,
            })),
            {
              id: "remove",
              label: chinese() ? "移除前缀" : "Remove prefix",
              disabled: !commitPrefix(text()),
            },
          ]}
          onSelect={({ id }) => {
            const next = withPrefix(text(), id === "remove" ? "" : id);
            input?.focus();
            if (next === text()) return;
            if (!input) return edit(next);
            // 只替换类型和范围，正文与输入法的撤销记录由原生输入框维护。
            input.setSelection(0, commitPrefix(text())?.[0].length ?? 0);
            input.insertText(id === "remove" ? "" : (commitPrefix(next)?.[0] ?? ""));
          }}
        />
        <MenuTrigger
          icon="RotateCcwClock"
          tone="muted"
          small
          accessibilityLabel="Recent messages"
          disabled={!!w.writing()}
          items={recent().map((message, i) => ({ id: String(i), label: message }))}
          onSelect={(e) => useMessage(recent()[Number(e.id)])}
        />
      </View>
      <View
        accessibilityLabel="Resize commit message"
        style={{
          height: 5,
          // 抵消两侧大部分间距，保留拖动区域的高度。
          marginTop: -3,
          marginBottom: -3,
          cursor: "row-resize",
          justifyContent: "center",
        }}
        onMouseEnter={() => resizeHover.set(true)}
        onMouseLeave={() => resizeHover.set(false)}
        onTouchStart={(e) => {
          resizing.set(true);
          height.begin();
          drag = height.value() + e.pageY;
        }}
        onTouchMove={(e) => height.move(Math.round(drag - e.pageY))}
        onTouchEnd={() => {
          resizing.set(false);
          height.save();
        }}
      >
        <View
          style={{
            height: 2,
            backgroundColor: resizeHover() || resizing() ? colors().selected : "transparent",
          }}
        />
      </View>
      <CommitMessage
        bind={(node) => {
          input = node;
        }}
        label="Draft"
        placeholder={
          canReview() && !text().trim()
            ? chinese()
              ? "请输入提交信息"
              : "Enter a commit message"
            : t("Commit message")
        }
        value={text()}
        focus={() => {
          draftFocused.set(true);
          w.focusedControl = restoreDraft;
        }}
        blur={() => {
          if (w.focusedControl === restoreDraft) w.focusedControl = undefined;
          draftFocused.set(false);
          flush();
        }}
        edit={edit}
        height={height.value()}
      />
      <If when={w.files().some((f) => f.source === "conflict")}>
        <Label
          size="small"
          tone="modified"
          text={chinese() ? "请先解决冲突" : "Resolve conflicts before committing"}
        />
      </If>
      <If when={staleAmend()}>
        <Label
          tone="negative"
          size="small"
          text={
            chinese()
              ? "分支或 HEAD 已改变，请退出修订后重新选择"
              : "Branch or HEAD changed. Exit Amend and review the new target."
          }
        />
      </If>
      <If when={!!amend()}>
        <Label
          tone="modified"
          size="small"
          text={(chinese() ? "修订 " : "Amending ") + amend().slice(0, 8) + " · " + originalTitle()}
        />
      </If>
      <If when={!!amend() && !staleAmend() && !!published()}>
        <Label
          size="small"
          tone="modified"
          text={
            (chinese() ? "修订将改写远端跟踪分支已包含的提交 · " : "Rewrites a commit seen on ") +
            published()
          }
        />
      </If>
      <If when={!!text() && !text().trim()}>
        <Label
          size="small"
          tone="negative"
          text={chinese() ? "提交信息不能为空" : "A commit message is required"}
        />
      </If>
      <View class="flex-row flex-wrap items-center gap-x-2 gap-y-1 py-1">
        <Check
          small
          checked={!!amend()}
          label="Amend"
          disabled={!!w.writing() || (!amend() && !w.commitState()?.head)}
          action={toggleAmend}
        />
        <Check
          small
          checked={skip()}
          label="Skip hooks"
          hint="Skip pre-commit and commit-msg hooks (--no-verify)"
          disabled={!!w.writing()}
          action={() => skip.set(!skip())}
        />
        <If when={length() > 0}>
          <View class="flex-1" />
          <Label size="small" tone={length() > 72 ? "modified" : "muted"} text={length() + "/72"} />
        </If>
      </View>
      <If when={warning()}>
        {(entry) => (
          <View class="gap-1">
            <MenuTrigger
              icon="CircleAlert"
              tone="modified"
              accessibilityLabel="Commit warnings"
              text={entry().items.length + " · " + t(entry().items[0].reason)}
              items={entry().items.map((item, i) => ({
                id: String(i),
                label: [item.path, t(item.reason)].filter(Boolean).join(" · "),
              }))}
              onSelect={() => {
                if (canReview()) w.review.set({ amend: amend(), message: text, edit });
              }}
            />
            <View class="flex-row items-center gap-1">
              <Button small label="Cancel" action={() => warning.set(null)} />
              <Button
                small
                label={
                  entry().sync === "push"
                    ? "Commit and Push Anyway"
                    : entry().sync
                      ? "Commit and Force Push Anyway"
                      : "Commit Anyway"
                }
                disabled={disabled() || (!!entry().sync && !!amend())}
                action={() => submitMode(entry().sync, entry().key)}
              />
            </View>
          </View>
        )}
      </If>
      <CommitBar
        options={amend() ? undefined : commitOptions(w, submitMode)}
        loading={
          w.operations()[0]?.state === "Running" &&
          ["Commit", "Commit & Push", "Amend"].includes(w.operations()[0].label)
        }
        amend={!!amend()}
        disabled={disabled()}
        reason={reason()}
        submit={submit}
      />
    </View>
  );
}
