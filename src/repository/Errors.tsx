import { reason } from "../git/errors";
import { ModalHeading, ModalFooter, Modal } from "../ui/Dialog";
import { ErrorDetails } from "../ui/ErrorDetails";
import { chinese, failedLabel, t } from "../settings/i18n";
import { effect, Scroll, View } from "nsh";
import { Button } from "../ui/Controls";
import type { Workbench } from "./workbench";

// 错误弹窗只显示未确认的提示；确定后关闭入口，内联错误仍留在原视图。
export function ErrorDialog(p: {
  w: Workbench;
  close: () => void;
  tools: () => void;
  console: () => void;
}) {
  const w = p.w;
  effect(() => {
    if (!w.pendingErrors().length) p.close();
  });
  const messages = () =>
    w
      .pendingErrors()
      .filter(([, text], i, all) => all.findIndex(([, message]) => message === text) === i);
  // 只定位仓库中仍存在的路径，多个匹配时留在更改列表供用户选择。
  function target() {
    const files = w.files().filter((f) =>
      messages().some(([, message]) => {
        const kind = reason(message);
        return (
          (kind === "conflict" && f.source === "conflict") ||
          (kind === "overwrite" && message.split("\n").some((line) => line.trim() === f.path))
        );
      }),
    );
    const paths = new Set(files.map((f) => f.path));
    return paths.size === 1 ? files[0].path : "";
  }
  function acknowledge() {
    w.acknowledgeErrors();
    p.close();
  }
  return (
    <Modal label={failedLabel(w.failure())} testID="error-dialog" width={460} close={p.close}>
      <ModalHeading icon="CircleAlert" text={failedLabel(w.failure())} tone="negative" />
      <Scroll class="shrink">
        <View class="gap-3">
          <Each of={messages()}>
            {(entry) => (
              <ErrorDetails
                title={t(entry()[0] === "Write" && w.failure() ? w.failure() : entry()[0])}
                message={entry()[1]}
              />
            )}
          </Each>
        </View>
      </Scroll>
      <ModalFooter class="flex-row flex-wrap items-center justify-end gap-2">
        <If when={messages().some(([, msg]) => ["gitMissing", "hookPath"].includes(reason(msg)))}>
          <Button
            dialog
            label={chinese() ? "打开工具设置" : "Open Tools settings"}
            disabled={!!w.writing()}
            action={() => {
              p.close();
              p.tools();
            }}
          />
        </If>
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
              w.reading.set(false);
              const path = target();
              if (path) w.showInChanges(path);
              else w.switchPanel("Changes");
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
              w.reading.set(false);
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
      </ModalFooter>
    </Modal>
  );
}
