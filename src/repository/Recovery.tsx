import { chinese, t } from "../settings/i18n";
import { Icon } from "../ui/Icon";
import { effect, signal, View } from "nsh";
import { MenuButton } from "nsh/base";
import { colors } from "../design/theme";
import { Label, Button } from "../ui/Controls";
import { pending, type Pending } from "../git/operation";
import { commitById } from "../git/history";
import { shortSha } from "../git/parse";
import type { Commit } from "../git/parse";
import { recover, type Resolution } from "../git/recovery";
import type { Workbench } from "./workbench";

export function Recovery(p: { w: Workbench }) {
  const w = p.w;
  const confirm = signal<{ state: Pending; action: Resolution; path?: string } | null>(null);
  const commits = signal<Commit[]>([]);
  effect(() => {
    const choice = confirm();
    commits.set([]);
    if (!choice || choice.path) return;
    void w.read(
      "Recovery preview",
      async (git) => [await commitById(git, choice.state.target)].filter(Boolean),
      commits.set,
    );
    return () => w.cancel("Recovery preview");
  });
  const conflicts = () => w.files().filter((f) => f.source === "conflict");
  const review = () => {
    w.sidebar.set(true);
    w.showTab("Changes");
    w.showFile(conflicts()[0]);
  };
  const strip = () => ({
    backgroundColor: colors().toolbar,
    borderBottomWidth: 1,
    borderColor: colors().line,
  });
  function perform(state: Pending, action: Resolution, path?: string) {
    if (w.writing() || w.busy().includes("Changes")) return;
    confirm.set(null);
    void w.write(action, async (git) => {
      await recover(git, state, action, path);
      if (action === "Abort") w.resetNavigation();
      if ((action === "Continue" || action === "Skip") && !(await pending(git)))
        w.focusAfterWrite();
    });
  }
  function execute() {
    const choice = confirm();
    if (choice) perform(choice.state, choice.action, choice.path);
  }
  function confirmMessage(choice: { action: Resolution; path?: string }) {
    return choice.path
      ? "Stage edited file: " + choice.path
      : choice.action === "Skip"
        ? "Discard resolution edits and skip the current commit?"
        : choice.action === "Abort"
          ? "Discard resolution edits and abort?"
          : "Continue with the staged resolution?";
  }
  return (
    <If
      when={w.pending()}
      else={
        <If when={conflicts().length && !w.busy().includes("Operation")}>
          <View class="flex-row items-center px-3 py-1 gap-2" style={strip()}>
            <Icon name="CircleAlert" color={colors().modified} />
            <Label
              grow
              bold
              tone="modified"
              text={(chinese() ? "未解决文件 · " : "Unresolved files · ") + conflicts().length}
            />
            <Button label="Review conflicts" primary action={review} />
          </View>
        </If>
      }
    >
      {(state) => (
        <View style={strip()}>
          <View class="flex-row items-center gap-2 px-3 py-1">
            <Icon
              name={conflicts().length ? "CircleAlert" : "CircleCheck"}
              color={conflicts().length ? colors().modified : colors().positive}
            />
            <Label
              text={chinese() ? t(state().kind) + "进行中" : state().kind + " in progress"}
              bold
            />
            <View
              class="rounded-md px-2 py-1"
              style={{ backgroundColor: conflicts().length ? colors().chip : colors().addition }}
            >
              <Label
                text={
                  conflicts().length
                    ? conflicts().length +
                      (chinese()
                        ? " 个冲突"
                        : conflicts().length === 1
                          ? " conflict"
                          : " conflicts")
                    : t("Ready to continue")
                }
                size="meta"
                tone={conflicts().length ? "modified" : "positive"}
                bold
              />
            </View>
            <View class="flex-1" />
            <If
              when={confirm()}
              else={
                <View class="flex-row items-center gap-2">
                  <Button
                    label="Abort"
                    disabled={!!w.writing()}
                    action={() => confirm.set({ state: state(), action: "Abort" })}
                  />
                  <If when={state().kind !== "Merge" && state().kind !== "Revert"}>
                    <Button
                      label="Skip"
                      disabled={!!w.writing()}
                      action={() => confirm.set({ state: state(), action: "Skip" })}
                    />
                  </If>
                  <If
                    when={conflicts().length}
                    else={
                      <Button
                        primary
                        label="Continue"
                        disabled={!!w.writing()}
                        action={() => perform(state(), "Continue")}
                      />
                    }
                  >
                    <MenuButton
                      accessibilityLabel="Resolved files"
                      items={conflicts().map((f) => ({ id: f.path, label: f.path }))}
                      onSelect={(e) => perform(state(), "Mark resolved", e.id)}
                    >
                      <Label text={t("Mark resolved…")} tone="accent" />
                    </MenuButton>
                    <Button label="Review conflicts" primary action={review} />
                  </If>
                </View>
              }
            >
              {(choice) => <Label size="meta" tone="negative" text={confirmMessage(choice())} />}
            </If>
          </View>
          <If when={confirm()}>
            {(choice) => (
              <>
                <View
                  testID="recovery-confirm-divider"
                  style={{ height: 1, backgroundColor: colors().line }}
                />
                <View class="px-3 py-1">
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1 min-w-0">
                      <If when={commits()[0]}>
                        {(row) => (
                          <View
                            class="flex-row items-center gap-2 px-2 rounded-md"
                            style={{ height: 25, backgroundColor: colors().sidebar }}
                          >
                            <Label text={shortSha(row().sha)} mono tone="muted" size="small" />
                            <Label text={row().title} size="meta" grow />
                          </View>
                        )}
                      </If>
                    </View>
                    <Button label="Cancel" action={() => confirm.set(null)} />
                    <Button primary label={"Confirm " + choice().action} action={execute} />
                  </View>
                </View>
              </>
            )}
          </If>
        </View>
      )}
    </If>
  );
}
