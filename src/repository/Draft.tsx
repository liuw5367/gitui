import { windows } from "../platform";
import { pickerEscape } from "../ui/listNavigation";
import { containingBranches } from "../git/refs";
import { splitPreference } from "../ui/split";
import type { InputRef } from "nsh/types";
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
import { uiFamily } from "../design/appearance";
import { chinese, t } from "../settings/i18n";
import { commit, upstream } from "../git/write";
import { Input } from "nsh/base";
import { Button, Label, Hint } from "../ui/Controls";
import { cleanup, computed, View, signal } from "nsh";
import * as Storage from "../settings/storage";
import { colors, type } from "../design/theme";
import type { Workbench } from "./workbench";

// 目录、分组组成稳定键，快速切换时不能把迟到结果写给其他分组。
export function Draft(p: { w: Workbench; group: string }) {
  const key = "draft.v1:" + JSON.stringify([p.w.repo.root, p.group]);
  const normal = signal("");
  const amendment = signal("");
  const amend = signal("");
  const amendBranch = signal("");
  const published = signal("");
  const originalTitle = signal("");
  const text = computed(() => (amend() ? amendment() : normal()));
  let input: InputRef | undefined;
  const restore = signal<string | null>(null);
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
  void Storage.getItem(key)
    .then((value) => {
      if (closed || edited) return;
      if (value) normal.set(value);
      else if (settings().git.loadTemplate) insertTemplate(true);
    })
    .catch(failed);
  cleanup(() => {
    flush();
    closed = true;
  });
  const height = splitPreference("layout.commitMessage", 64, 52, 168);
  let drag = 0;
  const dates = new Map<string, string>();
  const recent = signal<string[]>([]);
  const finding = signal(false),
    query = signal(""),
    cursor = signal(0);
  const closeSearch = () => {
    finding.set(false);
    input?.focus();
  };
  const composing = pickerEscape(closeSearch, finding);
  const matches = computed(() =>
    recent().filter((m) => m.toLowerCase().includes(query().trim().toLowerCase())),
  );
  function useMessage(message?: string) {
    if (!message || w.writing()) return;
    if (restore() === null) restore.set(text());
    finding.set(false);
    edit(message);
    input?.focus();
  }
  void p.w.read(
    "Messages",
    async (git) => {
      if (!(await git.run(["rev-list", "--all", "--max-count=1"])).trim()) return [];
      return (
        await git.run(["log", "--all", "-" + settings().git.recent, "-z", "--format=%cs%n%B"])
      )
        .split("\0")
        .map((raw) => {
          const message = raw.slice(11).trim();
          if (!dates.has(message)) dates.set(message, raw.slice(0, 10));
          return message;
        })
        .filter(Boolean);
    },
    (values) => {
      if (!closed) recent.set([...new Set(values)]);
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
  const description = () =>
    w.lists().staging
      ? undefined
      : w.lists().lists.find((list) => list.id === p.group)?.description;

  const skip = signal(false);
  const pushAfterCommit = signal(false);
  const draftFocused = signal(false);
  const restoreDraft = () => {
    if (!closed) input?.focus();
  };
  cleanup(() => {
    if (w.focusedControl === restoreDraft) w.focusedControl = undefined;
  });

  function insertTemplate(auto = false) {
    if (amend() || w.writing() || w.busy().includes("Template")) return;
    const before = text();
    void w.read(
      "Template",
      async (git) => {
        const content = await git.messageTemplate();
        if (!auto && !content?.trim())
          throw Error(
            chinese()
              ? "请检查 commit.template 配置和模板内容"
              : "Check commit.template and its contents",
          );
        return content;
      },
      (content) => {
        if (closed || !content?.trim() || amend() || w.writing() || text() !== before) return;
        if (auto) {
          if (!edited && !before) normal.set(content);
          return;
        }
        if (restore() === null) restore.set(before);
        edit(before ? before.trimEnd() + "\n\n" + content : content);
        input?.focus();
      },
    );
  }
  function toggleAmend() {
    if (w.writing() || w.busy().includes("Amend")) return;
    if (amend()) {
      amend.set("");
      restore.set(null);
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
        restore.set(null);
        originalTitle.set(body.split("\n")[0]);
        amend.set(sha);
        pushAfterCommit.set(false);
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
  const canReview = () =>
    !windows &&
    !staleAmend() &&
    !!w.commitState() &&
    !w.pending() &&
    !w.writing() &&
    !w.files().some((f) => f.source === "conflict") &&
    (!!included().length || !!amend());
  const disabled = () =>
    staleAmend() ||
    !w.canNavigate() ||
    !w.commitState() ||
    w.files().some((f) => f.source === "conflict") ||
    !!w.pending() ||
    w.busy().includes("Changes") ||
    !text().trim() ||
    w.busy().includes("Amend") ||
    (!amend() && !included().length);
  function submit() {
    submitMode(false);
  }
  function submitMode(pushOverride: boolean) {
    if (disabled()) return;
    const plan = w.planCommit(amend());
    const reviewed = w.reviewed();
    const message = text();
    flush();
    const target = amend(),
      bypass = skip();
    const sync = !target && (pushOverride || pushAfterCommit());
    void w.write(sync ? "Commit & Push" : target ? "Amend" : "Commit", async (git) => {
      w.writing.set(chinese() ? "正在准备提交…" : "Preparing commit…");
      const destination = sync ? await upstream(git) : null;
      await commit(git, plan, {
        message,
        skip: bypass,
        reviewed,
        onCommit: () => w.writing.set(chinese() ? "正在创建提交…" : "Creating commit…"),
      });
      w.committedPaths = new Set(plan.files.map((file) => file.path));
      w.focusAfterWrite();
      const unchanged = text() === message;
      amend.set("");
      restore.set(null);
      skip.set(false);
      pushAfterCommit.set(false);
      if (!closed && unchanged) {
        if (!target && settings().git.clearMessage) {
          edit("");
          flush();
        }
        recent.update((old) =>
          [message, ...old.filter((m) => m !== message)].slice(0, settings().git.recent),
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
        w.writing.set("Committed · pushing to " + destination.remote);
        const sha = (await git.run(["rev-parse", "HEAD"])).trim();
        await w.pushCreated(git, { target: destination, sha });
      }
    });
  }
  command(
    "commitPush",
    () => submitMode(true),
    () => !disabled() && !amend() && !!w.current()?.remote,
  );
  shortcut("commit", submit, undefined, () => !disabled());
  shortcut("commit", submit, { when: "always", overFocused: true }, draftFocused);
  return (
    <View class="gap-1">
      <View class="flex-row items-center">
        <View
          role="button"
          accessibilityLabel="Commit preview"
          tooltip={<Hint label={t("Commit preview")} />}
          disabled={!canReview()}
          class="flex-1 flex-row items-center gap-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
          style={{ height: 24 }}
          onPress={() => {
            if (canReview()) w.review.set({ amend: amend() });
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
              label: id + ":",
              subtitle: chinese() ? zh : en,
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
          items={[
            {
              id: "search",
              label: chinese() ? "搜索历史消息…" : "Search messages…",
              disabled: !recent().length,
            },
            {
              id: "template",
              label: chinese() ? "插入提交模板" : "Insert commit template",
              disabled: !!amend() || w.busy().includes("Template"),
            },
            ...(description() && !amend()
              ? [
                  {
                    id: "description",
                    label: chinese() ? "使用列表说明" : "Use changelist description",
                  },
                ]
              : []),
            ...(restore() !== null
              ? [{ id: "restore", label: chinese() ? "恢复原草稿" : "Restore draft" }]
              : []),
            ...recent().map((m, i) => ({
              id: String(i),
              label: m.split("\n")[0].slice(0, 72),
              subtitle: [dates.get(m), m.split("\n").slice(1).join(" ").trim().slice(0, 80)]
                .filter(Boolean)
                .join(" · "),
            })),
          ]}
          onSelect={(e) => {
            if (e.id === "search") {
              query.set("");
              cursor.set(0);
              finding.set(true);
              return;
            }
            if (e.id === "description") return useMessage(description());
            if (e.id === "template") return insertTemplate();
            if (e.id === "restore") {
              edit(restore() ?? "");
              restore.set(null);
              return;
            }
            useMessage(recent()[Number(e.id)]);
          }}
        />
      </View>
      <If when={finding()}>
        <View class="gap-1">
          <View class="flex-row items-center">
            <Input
              class="flex-1"
              autoFocus
              accessibilityLabel="Search commit messages"
              value={query()}
              placeholder={chinese() ? "搜索标题和正文" : "Search subject and body"}
              onChange={(e) => {
                query.set(e.value);
                cursor.set(0);
              }}
              onCompositionChange={(e) => composing.set(e.composing)}
              onKeyDown={(e) => {
                if (composing()) return;
                if (e.key === "ArrowDown")
                  cursor.set(Math.max(0, Math.min(cursor() + 1, matches().length - 1)));
                if (e.key === "ArrowUp") cursor.set(Math.max(0, cursor() - 1));
              }}
              onSubmit={() => !composing() && useMessage(matches()[cursor()])}
            />
            <Button compact icon="X" label="Close message search" action={closeSearch} />
          </View>
          <View
            role="button"
            accessibilityLabel="Use message"
            disabled={!matches().length}
            onPress={() => useMessage(matches()[cursor()])}
            tooltip={<Hint label={matches()[cursor()] ?? ""} />}
          >
            <Label
              size="small"
              tone="accent"
              text={
                matches().length
                  ? cursor() +
                    1 +
                    "/" +
                    matches().length +
                    " · " +
                    matches()[cursor()]?.split("\n")[0]
                  : t("No results")
              }
            />
          </View>
        </View>
      </If>
      <View
        accessibilityLabel="Resize commit message"
        style={{ height: 1, cursor: "row-resize", backgroundColor: colors().line }}
        hitSlop={{ top: 2, bottom: 2 }}
        onTouchStart={(e) => {
          height.begin();
          drag = height.value() + e.pageY;
        }}
        onTouchMove={(e) => height.move(Math.round(drag - e.pageY))}
        onTouchEnd={() => height.save()}
      />
      <Input
        ref={(node) => {
          input = node;
        }}
        multiline
        accessibilityLabel="Draft"
        placeholder={
          canReview() && !text().trim()
            ? chinese()
              ? "请输入提交信息"
              : "Enter a commit message"
            : t("Commit message")
        }
        value={text()}
        onFocus={() => {
          draftFocused.set(true);
          w.focusedControl = restoreDraft;
        }}
        onBlur={() => {
          if (w.focusedControl === restoreDraft) w.focusedControl = undefined;
          draftFocused.set(false);
          flush();
        }}
        onChange={(e) => edit(e.value)}
        style={{
          height: finding() ? 52 : height.value(),
          padding: 8,
          borderRadius: 6,
          backgroundColor: colors().canvas,
          borderWidth: 1,
          borderColor: colors().line,
          color: colors().ink,
          fontFamily: uiFamily(),
          fontSize: type.body,
        }}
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
        <Check
          small
          name="Push after commit"
          label="Push"
          checked={pushAfterCommit()}
          disabled={!!amend() || !!w.writing()}
          action={() => pushAfterCommit.set(!pushAfterCommit())}
        />
        <If when={length() > 0}>
          <View class="flex-1" />
          <Label size="small" tone={length() > 72 ? "modified" : "muted"} text={length() + "/72"} />
        </If>
      </View>
      <CommitBar
        loading={
          w.operations()[0]?.state === "Running" &&
          ["Commit", "Commit & Push", "Amend"].includes(w.operations()[0].label)
        }
        amend={!!amend()}
        disabled={disabled()}
        submit={submit}
      />
    </View>
  );
}
