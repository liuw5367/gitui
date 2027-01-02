import { Field, FieldLabel, FieldError } from "nsh-ui";
import { ResetPaths } from "../../ui/ResetPaths";
import { Alert, AlertDescription } from "nsh-ui";
import { displayLogPath } from "../../diagnostics";
import { useCopy } from "../../ui/Copy";
import { toolFiles } from "../windowsTools";
import { revealLabel, windows } from "../../platform";
import { openDirectory } from "../../reveal";
import { FeedbackContext } from "../../ui/Feedback";
import { configFolder } from "../storage";
import { cleanup, Scroll, signal, View } from "nsh";
import { Input } from "nsh-ui";
import { Button, Label } from "../../ui/Controls";
import { SettingsCard } from "../SettingsCard";
import { chinese as zh } from "../i18n";
import { detect, names, system, toolVersion, type Tool, type Tools } from "../tools";

type Report = { version?: string; error?: string };

export function ToolsPage(p: { tools: Tools; change: (tools: Tools) => void }) {
  const copy = useCopy();
  const notify = FeedbackContext();
  const paths = signal<Tools>(system);
  const report = signal<Partial<Record<Tool, Report>>>({});
  const busy = signal(false);
  const failure = signal("");
  // 编辑、重置或离开时忽略旧探测。输入过程不执行尚未确认的路径。
  let generation = 0;
  cleanup(() => {
    generation++;
  });
  function clear() {
    generation++;
    paths.set(system);
    report.set({});
    failure.set("");
    busy.set(false);
  }
  async function verify(tools: Tools) {
    clear();
    const current = generation;
    busy.set(true);
    try {
      const resolved = await detect(tools);
      if (current !== generation) return;
      paths.set(resolved.paths);
      // 各工具独立返回，npx 失败或较慢时仍可查看 Git 和 Node 的版本。
      await Promise.all(
        names.map(async (name) => {
          let result: Report;
          try {
            result = { version: await toolVersion(resolved, name) };
          } catch (error) {
            result = { error: String(error) };
          }
          if (current === generation) report.update((old) => ({ ...old, [name]: result }));
        }),
      );
    } catch (error) {
      if (current === generation) failure.set(String(error));
    } finally {
      if (current === generation) busy.set(false);
    }
  }
  void verify(p.tools);
  function status(name: Tool) {
    const info = report()[name];
    if (!info) return busy() ? "…" : " ";
    return info.error || info.version || (zh() ? "不可用" : "Unavailable");
  }
  return (
    <Scroll class="flex-1" style={{ marginRight: -20 }}>
      <View class="gap-3" style={{ paddingRight: 20 }}>
        <Label
          text={
            windows
              ? zh()
                ? "留空时使用系统 PATH，或填写可信的 git.exe、node.exe 和 npx.cmd 完整路径。"
                : "Use PATH or enter trusted absolute paths to git.exe, node.exe and npx.cmd."
              : zh()
                ? "路径留空时使用系统工具。请只指定可信程序。"
                : "Leave paths blank for system tools. Choose trusted executables only."
          }
          tone="muted"
          size="meta"
        />
        <SettingsCard rows>
          <Each of={names}>
            {(name) => (
              <Field
                invalid={!!report()[name()]?.error}
                class="gap-1 border-b border-border last:border-b-0 py-2"
                style={{ minHeight: 44 }}
              >
                <View class="flex-row gap-2 items-center">
                  <View style={{ width: 48 }}>
                    <FieldLabel>
                      {name() === "git" ? "Git" : name() === "node" ? "Node" : "npx"}
                    </FieldLabel>
                  </View>
                  <Input
                    class="flex-1"
                    accessibilityLabel={name() + " path"}
                    value={p.tools[name()]}
                    placeholder={windows ? "C:/…/" + toolFiles[name()] : "/path/to/" + name()}
                    size="sm"
                    autoCorrect={false}
                    cleanable
                    onChange={(e) => {
                      clear();
                      p.change({ ...p.tools, [name()]: e.value });
                    }}
                  />
                </View>
                <View class="flex-row items-center gap-2" style={{ paddingLeft: 56 }}>
                  <If
                    when={report()[name()]?.error}
                    else={<Label text={status(name())} size="meta" />}
                  >
                    <View selectable class="flex-1">
                      <FieldError>{status(name())}</FieldError>
                    </View>
                  </If>
                  <If when={!p.tools[name()] && paths()[name()]}>
                    <Label grow text={paths()[name()]} size="meta" tone="muted" />
                  </If>
                </View>
              </Field>
            )}
          </Each>
        </SettingsCard>
        <If when={failure()}>
          <Alert variant="destructive">
            <AlertDescription>
              <View selectable>
                <Label wrap text={failure()} tone="negative" size="meta" />
              </View>
            </AlertDescription>
          </Alert>
        </If>
        <View class="flex-row justify-end gap-2">
          <ResetPaths
            custom={names.some((name) => !!p.tools[name])}
            reset={() => {
              p.change(system);
              void verify(system);
            }}
          />
          <Button
            icon="RefreshCw"
            label="Detect"
            loading={busy()}
            action={() => void verify(p.tools)}
          />
        </View>
        <SettingsCard>
          <View class="flex-row items-center gap-2">
            <Label bold grow text={zh() ? "应用日志" : "Application log"} />
            <Button
              small
              label={zh() ? "复制日志路径" : "Copy log path"}
              action={() => void copy(displayLogPath())}
            />
            <Button
              small
              label={revealLabel}
              action={() =>
                void openDirectory(configFolder()).catch(() =>
                  notify("Could not open log folder", "error"),
                )
              }
            />
          </View>
          <View selectable>
            <Label size="meta" tone="muted" text={displayLogPath()} />
          </View>
        </SettingsCard>
      </View>
    </Scroll>
  );
}
