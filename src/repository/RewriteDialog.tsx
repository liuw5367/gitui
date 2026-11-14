import { uiFamily } from "../design/appearance";
import { t } from "../settings/i18n";
import { CommitPreview } from "./CommitPreview";
import { Sequence } from "./Sequence";
import { cleanup, computed, effect, signal, View } from "nsh";
import { Input } from "nsh/base";
import { colors, type } from "../design/theme";
import { commitById } from "../git/history";
import { shortSha, type Commit } from "../git/parse";
import {
  prepare,
  applyPlan,
  restore,
  todo,
  type Row,
  type Plan,
  type Rewrite,
} from "../git/rewrite";
import { Label, Button } from "../ui/Controls";
import type { Workbench } from "./workbench";

export function RewriteDialog(p: { w: Workbench; request: Rewrite }) {
  const w = p.w,
    req = p.request;
  const plan = signal<Plan | null>(null);
  const message = signal("");
  const stash = signal(w.autoStash());
  const dirty = () => w.files().some((f) => f.source !== "untracked");
  const interactive = req.mode === "Interactive rebase";
  const rows = signal<Row[]>([]);
  const warning = computed(() => {
    const data = plan();
    if (!data || !interactive) return "";
    try {
      if (todo(rows(), data.rows) === todo(data.rows, data.rows))
        return "Choose an action or reorder commits.";
    } catch (e) {
      return String(e);
    }
    return "";
  });
  void w.read(
    "Plan",
    (git) => prepare(git, req),
    (data) => {
      message.set(data.message);
      rows.set(data.rows);
      plan.set(data);
    },
  );
  cleanup(() => w.cancel("Plan"));
  function submit() {
    const draft = plan();
    if (!draft || w.writing() || w.busy().includes("Changes")) return;
    const text = message(),
      steps = rows();
    w.rewrite.set(null);
    void w.write(req.mode, async (git) => {
      w.undo.set(await applyPlan(git, req, steps, text, stash()));
      // 消息改写和 Squash 之后，目标提交到新 HEAD 的距离等于后续重放条数。
      w.focusAfterWrite(interactive ? "HEAD" : "HEAD~" + (draft.rows.length - req.selected.length));
    });
  }
  return (
    <>
      <View class="absolute inset-0 bg-black/10" onPress={() => w.rewrite.set(null)} />
      <View
        class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
        style={{
          top: 48,
          width: 548,
          maxHeight: "84%",
          backgroundColor: colors().canvas,
          borderColor: colors().line,
          borderWidth: 1,
        }}
      >
        <Label text={req.mode + " · " + req.head} bold size="title" />
        <If
          when={plan()}
          else={<Label text={w.errors().Plan || "Checking history…"} tone="muted" />}
        >
          {(data) => (
            <>
              <Label
                text={
                  shortSha(data().rows[0].commit.sha) +
                  " → " +
                  shortSha(req.sha) +
                  " · " +
                  data().rows.length +
                  " commits in range"
                }
                mono
                size="meta"
              />
              <If when={req.mode === "Squash"}>
                <Label
                  text={
                    "Combine " +
                    req.selected.length +
                    " commits · " +
                    req.selected.map((c) => shortSha(c.sha)).join(" + ")
                  }
                  size="meta"
                  tone="accent"
                />
              </If>
              <If when={interactive}>
                <Sequence rows={rows()} change={(next) => rows.set(next)} />
                <If when={warning()}>
                  <Label text={warning()} tone="modified" size="meta" />
                </If>
              </If>
              <If when={!interactive}>
                <CommitPreview rows={data().rows.map((row) => row.commit)} />
                <Input
                  multiline
                  accessibilityLabel="New commit message"
                  value={message()}
                  onChange={(e) => message.set(e.value)}
                  style={{
                    height: 110,
                    flexShrink: 1,
                    padding: 8,
                    fontFamily: uiFamily(),
                    fontSize: type.body,
                    color: colors().ink,
                    backgroundColor: colors().sidebar,
                    borderRadius: 6,
                  }}
                />
              </If>
              <View class="flex-row items-center gap-2">
                <Button
                  label="Auto stash"
                  icon={stash() ? "SquareCheck" : "Square"}
                  action={() => stash.set(!stash())}
                />
                <If when={dirty() && !stash()}>
                  <Label
                    grow
                    text={t("Commit or stash tracked changes first.")}
                    tone="modified"
                    size="meta"
                  />
                </If>
              </View>
              <Label
                text={t("This rewrites local history. Published commits may require a force push.")}
                size="meta"
                tone="modified"
              />
            </>
          )}
        </If>
        <View class="flex-row justify-end gap-2">
          <Button label="Cancel" action={() => w.rewrite.set(null)} />
          <Button
            label={req.mode}
            primary
            disabled={
              (dirty() && !stash()) ||
              !plan() ||
              !!warning() ||
              (!interactive && !message().trim()) ||
              !!w.writing()
            }
            action={submit}
          />
        </View>
      </View>
    </>
  );
}

export function RestoreDialog(p: { w: Workbench }) {
  const w = p.w;
  const commits = signal<Commit[]>([]);
  effect(() => {
    const point = w.restoring() ? w.undo() : null;
    commits.set([]);
    if (!point) return;
    void w.read(
      "Restore preview",
      async (git) =>
        [await commitById(git, point.sha), await commitById(git, point.original)].filter(Boolean),
      commits.set,
    );
    return () => w.cancel("Restore preview");
  });
  return (
    <If when={w.restoring() ? w.undo() : null}>
      {(point) => (
        <>
          <View class="absolute inset-0 bg-black/10" onPress={() => w.restoring.set(false)} />
          <View
            class="absolute self-center p-4 gap-3 rounded-xl shadow-lg"
            style={{
              top: 52,
              width: 420,
              backgroundColor: colors().canvas,
              borderColor: colors().line,
              borderWidth: 1,
            }}
          >
            <Label text={"Restore " + point().head + " before rewrite?"} size="title" bold />
            <If
              when={commits().length}
              else={
                <Label
                  text={w.errors()["Restore preview"] || t("Loading…")}
                  size="meta"
                  tone="muted"
                />
              }
            >
              <CommitPreview rows={commits()} />
            </If>
            <Label
              text={t("This changes local history and files. Remotes stay unchanged.")}
              tone="modified"
              size="meta"
            />
            <View class="flex-row justify-end gap-2">
              <Button label="Cancel" action={() => w.restoring.set(false)} />
              <Button
                label="Restore history"
                primary
                disabled={!!w.writing() || w.busy().includes("Changes")}
                action={() => {
                  const saved = point();
                  w.restoring.set(false);
                  void w.write("Restore history", async (git) => {
                    await restore(git, saved);
                    w.undo.set(null);
                    w.focusAfterWrite(saved.original);
                  });
                }}
              />
            </View>
          </View>
        </>
      )}
    </If>
  );
}
