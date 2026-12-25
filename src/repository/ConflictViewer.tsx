import { t } from "../settings/i18n";
import { MergeViewer } from "./MergeViewer";
import { Scroll, signal, Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyButton, Selectable } from "../ui/Copy";
import { resolveFile, type Choice, type Conflict } from "../git/conflicts";
import type { Workbench } from "./workbench";

export function ConflictViewer(p: { w: Workbench; conflict: Conflict }) {
  const c = p.conflict,
    w = p.w;
  // 可逐块解决的冲突直接展示三栏对比，原始整文件视图由 Whole file 切换。
  const blocks = signal(!!c.merge);
  const choice = signal<Choice | null>(null);
  const rebase = c.operation?.kind === "Rebase";
  const manual = !c.operation || [c.ours, c.theirs].some((v) => v && !v.mode.startsWith("100"));
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  function accept() {
    const action = choice();
    if (!action || busy() || w.preview().conflict !== c) return;
    choice.set(null);
    void w.write(action, (git) => resolveFile(git, c, action));
  }
  function side(ours: boolean) {
    const version = ours ? c.ours : c.theirs;
    const label = ours ? "Accept Yours" : "Accept Theirs";
    const title = ours ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
    const id = ours ? c.operation?.head : c.operation?.target;
    return (
      <View class="flex-1 gap-2 p-2">
        <View class="flex-row items-center gap-1">
          <Label text={title + (id ? " · " + id.slice(0, 8) : "")} bold grow />
          <If when={id}>{(sha) => <CopyButton tiny label={"Copy SHA " + sha()} text={sha()} />}</If>
        </View>
        <Scroll class="flex-1">
          <Selectable>
            <Text
              style={{
                fontFamily: w.diffOptions().family,
                fontSize: w.diffOptions().size,
                color: colors().ink,
              }}
            >
              {version ? (version.text ?? version.message) : "Deleted"}
            </Text>
          </Selectable>
        </Scroll>
        <If when={!manual}>
          <Button label={label} disabled={busy() || !!choice()} action={() => choice.set(label)} />
        </If>
      </View>
    );
  }
  return (
    <If
      when={blocks() ? c.merge : undefined}
      else={
        <View class="flex-1">
          <View class="flex-row flex-1">
            {side(true)}
            <View style={{ width: 1, backgroundColor: colors().line }} />
            {side(false)}
          </View>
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
                  <If when={c.merge}>
                    <Button
                      label="Resolve blocks"
                      disabled={busy()}
                      action={() => blocks.set(true)}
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
                      label={"Confirm " + action()}
                      disabled={busy()}
                      action={accept}
                    />
                  </View>
                </View>
              )}
            </If>
          </View>
        </View>
      }
    >
      {(source) => (
        <MergeViewer w={w} conflict={c} source={source()} close={() => blocks.set(false)} />
      )}
    </If>
  );
}
