import { Check } from "../ui/Check";
import { command } from "../settings/commands";
import { CommitBar } from "../ui/CommitBar";
import { Hint } from "../ui/Controls";
import { shortcut } from "../settings/shortcuts";
import { settings } from "../settings/store";
import { uiFamily } from "../design/appearance";
import { chinese, t } from "../settings/i18n";
import { commit, push, upstream } from "../git/write";
import { Input, MenuButton } from "nsh/base";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { cleanup, View, signal } from "nsh";
import * as Storage from "../settings/storage";
import { colors, type } from "../design/theme";
import type { Workbench } from "./workbench";

// 目录、分组组成稳定键，快速切换时不能把迟到结果写给其他分组。
export function Draft(p: { w: Workbench; group: string }) {
  const key = "draft.v1:" + JSON.stringify([p.w.repo.root, p.group]);
  const text = signal("");
  let dirty = false;
  let edited = false;
  let timer: number | undefined;
  let closed = false;
  function failed() {
    if (!closed) p.w.errors.update((old) => ({ ...old, Draft: "Draft storage unavailable" }));
  }
  function flush() {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const save = text() ? Storage.setItem(key, text()) : Storage.removeItem(key);
    void save.catch(failed);
  }
  void Storage.getItem(key)
    .then((value) => {
      if (!closed && !edited && value) text.set(value);
    })
    .catch(failed);
  cleanup(() => {
    flush();
    closed = true;
  });
  const recent = signal<string[]>([]);
  void p.w.read(
    "Messages",
    async (git) => {
      if (!(await git.run(["rev-list", "--all", "--max-count=1"])).trim()) return [];
      return (await git.run(["log", "--all", "-" + settings().git.recent, "-z", "--format=%B"]))
        .split("\0")
        .map((t) => t.trim())
        .filter(Boolean);
    },
    (values) => {
      if (!closed) recent.set(values);
    },
  );
  function edit(value: string) {
    text.set(value);
    edited = dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
  }
  const w = p.w;
  const amend = signal("");
  const skip = signal(false);
  const pushAfterCommit = signal(false);
  const draftFocused = signal(false);
  let previous = "";
  function toggleAmend() {
    if (w.writing() || w.busy().includes("Amend")) return;
    if (amend()) {
      amend.set("");
      edit(previous);
      return;
    }
    const before = text();
    void w.read(
      "Amend",
      (git) => git.run(["log", "-1", "--format=%H%x00%B", "HEAD"]),
      (raw) => {
        if (closed || text() !== before) return;
        const [sha, body] = raw.split("\0");
        previous = before;
        amend.set(sha);
        pushAfterCommit.set(false);
        edit(body.trimEnd());
      },
    );
  }
  const included = () =>
    w.lists().staging ? w.files().filter((f) => f.source === "index") : w.included();
  const disabled = () =>
    w.lines() ||
    w.files().some((f) => f.source === "conflict") ||
    w.restoring() ||
    !!w.rewrite() ||
    !!w.dialog() ||
    !!w.syncDialog() ||
    !!w.stashAction() ||
    !!w.pending() ||
    !!w.writing() ||
    w.busy().includes("Changes") ||
    !text().trim() ||
    w.busy().includes("Amend") ||
    (!amend() && !included().length);
  function submit() {
    submitMode(false);
  }
  function submitMode(pushOverride: boolean) {
    if (disabled()) return;
    const message = text();
    const files = included();
    const parts = w.lists().staging ? new Map() : w.parts();
    flush();
    const target = amend(),
      bypass = skip();
    const sync = !target && (pushOverride || pushAfterCommit());
    void w.write(sync ? "Commit & Push" : target ? "Amend" : "Commit", async (git) => {
      const destination = sync ? await upstream(git) : null;
      await commit(git, files, message, target, bypass, parts);
      w.focusAfterWrite();
      amend.set("");
      skip.set(false);
      pushAfterCommit.set(false);
      if (!closed && text() === message) {
        if (settings().git.clearMessage) {
          edit("");
          flush();
        }
        recent.update((old) =>
          [message, ...old.filter((m) => m !== message)].slice(0, settings().git.recent),
        );
      } else if (
        closed &&
        settings().git.clearMessage &&
        (await Storage.getItem(key).catch(() => null)) === message
      ) {
        await Storage.removeItem(key).catch(failed);
      }
      if (destination) {
        w.checkFiles(new Set());
        w.writing.set("Committed · pushing to " + destination.remote);
        w.pushing.set(git);
        try {
          await push(git, destination);
        } catch (e) {
          throw Error(
            String(e).includes("Cancelled")
              ? "Committed locally. Push stopped. Verify remote status."
              : "Committed locally. Push failed: " + String(e),
          );
        }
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
        <Label
          grow
          size="meta"
          text={
            (p.group === "default" &&
            p.w.lists().lists.find((l) => l.id === p.group)?.title === "Default Changelist"
              ? t("Default Changelist")
              : (p.w.lists().lists.find((l) => l.id === p.group)?.title ?? "")) +
            " · " +
            included().length +
            (w.lists().staging
              ? chinese()
                ? " 项已暂存"
                : " staged"
              : chinese()
                ? " 项已纳入"
                : " included")
          }
        />
        <MenuButton
          tooltip={<Hint label="Recent messages" />}
          accessibilityLabel="Recent messages"
          disabled={!recent().length}
          items={recent().map((m, i) => ({ id: String(i), label: m.split("\n")[0].slice(0, 72) }))}
          onSelect={(e) => edit(recent()[Number(e.id)])}
          style={{ width: 24, height: 22 }}
          class="items-center justify-center"
        >
          <Icon name="RotateCcwClock" color={colors().muted} />
        </MenuButton>
      </View>
      <Input
        multiline
        accessibilityLabel="Draft"
        placeholder={t("Commit message")}
        value={text()}
        onFocus={() => draftFocused.set(true)}
        onBlur={() => {
          draftFocused.set(false);
          flush();
        }}
        onChange={(e) => edit(e.value)}
        style={{
          height: 64,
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
      <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1 py-1">
        <Check
          small
          checked={!!amend()}
          label="Amend"
          disabled={!!w.writing()}
          action={toggleAmend}
        />
        <Check
          small
          checked={skip()}
          label="No-verify"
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
      </View>
      <CommitBar amend={!!amend()} disabled={disabled()} submit={submit} />
    </View>
  );
}
