import { t } from "../settings/i18n";
import { MergeViewer } from "./MergeViewer";
import { Scroll, signal, Text, View } from "nsh";
import { DiffView } from "nsh/base";
import { colors } from "../design/theme";
import { diffStyles } from "../ui/diff/display";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import { resolveFile, type Choice, type Conflict } from "../git/conflicts";
import type { Workbench } from "./workbench";

export function ConflictViewer(p: { w: Workbench; conflict: Conflict }) {
  const c = p.conflict,
    w = p.w;
  // 可解析冲突块的普通文本直接进入全文件三栏对比；其余冲突保留整文件左右取舍。
  const choice = signal<Choice | null>(null);
  const rebase = c.operation?.kind === "Rebase";
  const manual = !c.operation || [c.ours, c.theirs].some((v) => v && !v.mode.startsWith("100"));
  const readable =
    (!c.ours || c.ours.text !== undefined) && (!c.theirs || c.theirs.text !== undefined);
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  function accept() {
    const action = choice();
    if (!action || busy() || w.preview().conflict !== c) return;
    choice.set(null);
    void w.write(action, (git) => resolveFile(git, c, action));
  }
  function confirmLabel(action: Choice) {
    if (action === "Mark resolved") return "Confirm Mark resolved";
    return action === "Accept Yours" ? "Confirm accept left" : "Confirm accept right";
  }
  function title(ours: boolean) {
    return ours ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
  }
  function sha(ours: boolean) {
    return ours ? c.operation?.head : c.operation?.target;
  }
  function header(ours: boolean) {
    const version = ours ? c.ours : c.theirs;
    const id = sha(ours);
    return (
      <View
        class="flex-row flex-1 min-w-0 items-center gap-1 px-2"
        style={{ height: 32, backgroundColor: colors().sidebar }}
      >
        <Label text={title(ours) + (id ? " · " + id.slice(0, 8) : "")} bold size="meta" grow />
        <If when={!version}>
          <Label text="Deleted" size="meta" tone="muted" />
        </If>
        <If when={id}>
          {(value) => <CopyButton tiny label={"Copy SHA " + value()} text={value()} />}
        </If>
      </View>
    );
  }
  function headers() {
    return (
      <View class="flex-row" style={{ gap: 1, backgroundColor: colors().line }}>
        {header(true)}
        {header(false)}
      </View>
    );
  }
  function readableView() {
    const prefs = w.diffOptions();
    return (
      <View class="flex-1">
        {headers()}
        <DiffView
          class="flex-1"
          accessibilityLabel="Conflict file diff"
          oldValue={c.ours?.text ?? ""}
          newValue={c.theirs?.text ?? ""}
          language={c.file.path}
          layout="split"
          expandAll
          indicators="classic"
          styles={diffStyles()}
          inline={prefs.inline}
          lineNumbers={prefs.numbers}
          highlighting={prefs.syntax}
          softWrap={prefs.wrap}
          fontFamily={prefs.family}
          fontSize={prefs.size}
          lineHeight={prefs.size + prefs.spacing}
        />
      </View>
    );
  }
  // 二进制、特殊文件或超限内容没有可 diff 的正文，保留摘要文本。
  function message(ours: boolean) {
    const version = ours ? c.ours : c.theirs;
    const prefs = w.diffOptions();
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
        <Scroll class="flex-1 p-2">
          <Selectable>
            <Text
              style={{
                fontFamily: prefs.family,
                fontSize: prefs.size,
                color: colors().ink,
              }}
            >
              {version ? (version.text ?? version.message) : "Deleted"}
            </Text>
          </Selectable>
        </Scroll>
      </View>
    );
  }
  function messageView() {
    return (
      <View class="flex-1">
        {headers()}
        <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
          {message(true)}
          <View style={{ width: 1, backgroundColor: colors().line }} />
          {message(false)}
        </View>
      </View>
    );
  }
  function legacy() {
    return (
      <View class="flex-1">
        {readable ? readableView() : messageView()}
        <View class="p-2 gap-1" style={{ backgroundColor: colors().toolbar }}>
          <If
            when={choice()}
            else={
              <View class="flex-row items-center gap-2">
                <Label
                  grow
                  size="small"
                  tone="muted"
                  text={t("Edited externally? Refresh before staging.")}
                />
                <If when={!manual}>
                  <Button
                    label="Accept left file"
                    disabled={busy()}
                    action={() => choice.set("Accept Yours")}
                  />
                  <Button
                    label="Accept right file"
                    disabled={busy()}
                    action={() => choice.set("Accept Theirs")}
                  />
                </If>
                <Button
                  label="Mark resolved"
                  disabled={busy()}
                  action={() => choice.set("Mark resolved")}
                />
              </View>
            }
          >
            {(action) => (
              <View class="gap-1">
                <Label
                  text={
                    action() === "Mark resolved"
                      ? "Stage working copy of " + c.file.path
                      : ((action() === "Accept Yours" ? c.ours : c.theirs)
                          ? "Overwrite local edits and stage "
                          : "Delete and stage removal of ") + c.file.path
                  }
                  tone="negative"
                />
                <View class="flex-row gap-2">
                  <Button label="Cancel" action={() => choice.set(null)} />
                  <Button
                    primary
                    label={confirmLabel(action())}
                    disabled={busy()}
                    action={accept}
                  />
                </View>
              </View>
            )}
          </If>
        </View>
      </View>
    );
  }
  return (
    <If when={c.merge} else={legacy()}>
      {(source) => <MergeViewer w={w} conflict={c} source={source()} />}
    </If>
  );
}
