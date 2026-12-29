import { errorHint, reason } from "../git/errors";
import { Heading, footer, shade, surface } from "../ui/Dialog";
import { CopyButton, Selectable } from "../ui/Copy";
import { chinese, failedLabel, t } from "../settings/i18n";
import { uiFamily } from "../design/appearance";
import { effect, Scroll, Text, View } from "nsh";
import { colors, type } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import type { Workbench } from "./workbench";

// 错误弹窗只显示未确认的提示；确定后关闭入口，内联错误仍留在原视图。
export function ErrorDialog(p: { w: Workbench; close: () => void; console: () => void }) {
  const w = p.w;
  effect(() => {
    if (!w.pendingErrors().length) p.close();
  });
  const messages = () =>
    w
      .pendingErrors()
      .filter(([, text], i, all) => all.findIndex(([, message]) => message === text) === i);
  function acknowledge() {
    w.acknowledgeErrors();
    p.close();
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={p.close} />
      <View
        testID="error-dialog"
        accessibilityLabel={failedLabel(w.failure())}
        class="absolute self-center gap-3 shadow-lg shrink"
        style={{ ...surface(), width: 460, maxHeight: "78%" }}
      >
        <Heading icon="CircleAlert" text={failedLabel(w.failure())} tone="negative" />
        <Scroll class="shrink">
          <View class="gap-3">
            <Each of={messages()}>
              {(entry) => (
                <View class="gap-1.5">
                  <View class="flex-row items-center gap-2">
                    <Label
                      text={t(entry()[0] === "Write" && w.failure() ? w.failure() : entry()[0])}
                      tone="negative"
                      size="meta"
                      bold
                      grow
                    />
                    <CopyButton text={entry()[1]} label="Copy error" />
                  </View>
                  <If when={errorHint(entry()[1], chinese())}>
                    {(hint) => (
                      <Text
                        style={{ color: colors().ink, fontSize: type.body, fontFamily: uiFamily() }}
                      >
                        {hint()}
                      </Text>
                    )}
                  </If>
                  <View
                    class="p-2.5 rounded-md"
                    style={{
                      backgroundColor: colors().sidebar,
                      borderWidth: 1,
                      borderColor: colors().line,
                    }}
                  >
                    <Selectable>
                      <Text
                        style={{
                          color: colors().ink,
                          fontFamily: uiFamily(),
                          fontSize: type.meta,
                        }}
                      >
                        {entry()[1]}
                      </Text>
                    </Selectable>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
        <View class="flex-row flex-wrap items-center justify-end gap-2" style={footer()}>
          <If when={w.pendingErrors().some(([key]) => key === "Write") && !!w.failedLog()}>
            <Button
              dialog
              label={chinese() ? "查看 Git 控制台" : "View Git Console"}
              action={() => {
                p.close();
                w.consoleTarget.set(w.failedLog()?.id ?? null);
                p.console();
              }}
            />
          </If>
          <If
            when={
              w
                .pendingErrors()
                .some(([, message]) =>
                  ["overwrite", "conflict", "restoreStash"].includes(reason(message)),
                ) &&
              !w.invalidSelection() &&
              !w.historyMerge()
            }
          >
            <Button
              dialog
              label={chinese() ? "查看更改" : "Show Changes"}
              action={() => {
                p.close();
                w.sidebar.set(true);
                w.switchPanel("Changes");
              }}
            />
          </If>
          <If
            when={
              w
                .pendingErrors()
                .some(([, message]) =>
                  ["authentication", "upstream", "rejected", "ssh"].includes(reason(message)),
                ) && !w.historyMerge()
            }
          >
            <Button
              dialog
              label={chinese() ? "查看分支" : "Show Branches"}
              action={() => {
                p.close();
                w.sidebar.set(true);
                w.switchPanel("Branches");
              }}
            />
          </If>
          <If when={w.pendingErrors().some(([key]) => key === "Selection") && w.invalidSelection()}>
            <Button
              dialog
              label={chinese() ? "检查修改" : "Review changes"}
              action={() => {
                const path = w.invalidSelection();
                acknowledge();
                if (path) w.showInChanges(path);
              }}
            />
          </If>
          <If when={w.retryPush()}>
            {(retry) => (
              <Button
                dialog
                label={chinese() ? "查看提交" : "View commit"}
                action={() => {
                  const sha = retry().sha;
                  p.close();
                  w.jump(sha);
                }}
              />
            )}
          </If>
          <If when={w.retryPush()}>
            {(retry) => (
              <Button
                dialog
                label="Retry push"
                disabled={!!w.writing() || w.busy().includes("Changes")}
                action={() => {
                  const request = retry();
                  acknowledge();
                  void w.write("Push", (git) => w.pushCreated(git, request), true);
                }}
              />
            )}
          </If>
          <Button dialog primary dialogKey="enter" label="OK" action={acknowledge} />
        </View>
      </View>
    </>
  );
}
