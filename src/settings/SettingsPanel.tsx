import { Licenses } from "./pages/Licenses";
import { shade, footer, surface } from "../ui/Dialog";
import { initialPage } from "./menu";
import { PerformancePage } from "./pages/Performance";
import { historyDefaults } from "./performance";
import { GitPage } from "./pages/Git";
import { gitDefaults } from "./git";
import { Shortcuts } from "./pages/Shortcuts";
import { defaultKeys } from "./actions";
import { EditorPage, DiffPage } from "./pages/Code";
import { codeStyle, saveCodeStyle } from "./code";
import { defaults as codeDefaults, type Preferences } from "../ui/diff/preferences";
import { appearance, standard } from "../design/appearance";
import { AppearancePage } from "./pages/Appearance";
import { card } from "./card";
import { Theme } from "./pages/Theme";
import { chinese, t } from "./i18n";
import {
  computed,
  List,
  signal,
  cleanup,
  effect,
  keymap,
  setColorScheme,
  View,
  Scroll,
  windowSize,
} from "nsh";
import { Input } from "nsh/base";
import { Navigation } from "./Navigation";
import { Icon } from "../ui/Icon";
import { formatDate } from "./format";
import { colors } from "../design/theme";
import { Label, Button, fieldStyle, Segments } from "../ui/Controls";
import { chooseFolder } from "../repository/open";
import { saveSettings, settings, settingsError, type Settings } from "./store";
import { detect, names, versions, system, runtime } from "./tools";
import { scan } from "./scan";
import { frequencies, type Frequency } from "./schedule";
import { checkRelease, checkingRelease, repository, openRepository, version } from "./release";

export function SettingsPanel(p: { close: () => void; open: (path: string) => void }) {
  const page = signal(initialPage());
  const draft = signal(settings());
  const code = signal(codeStyle());
  const changeCode = (v: Partial<Preferences>) => code.set({ ...code(), ...v });
  cleanup(() => {
    setColorScheme(settings().scheme);
    appearance.set(settings().appearance);
  });
  const initial = settings();
  // 旧扫描目录也按末尾斜杠归一化。
  const roots = [...new Set(initial.roots.map((root) => root.replace(/\/+$/, "") || "/"))];
  // 旧配置只保存扁平结果，按最长匹配目录归入扫描行。
  const legacy = initial.repositories.filter(
    (path) =>
      !roots.some((root) => path === root || path.startsWith(root === "/" ? root : root + "/")),
  );
  let nextFolder = 0;
  const folderRow = (path: string, found: string[] = []) => ({
    id: nextFolder++,
    path: signal(path),
    found: signal(found),
  });
  const folders = signal(
    roots.length
      ? roots.map((root) =>
          folderRow(
            root,
            initial.scanResults?.[root] ??
              initial.repositories.filter(
                (path) =>
                  (path === root || path.startsWith(root === "/" ? root : root + "/")) &&
                  !roots.some(
                    (other) =>
                      other.length > root.length &&
                      (path === other || path.startsWith(other + "/")),
                  ),
              ),
          ),
        )
      : [folderRow("")],
  );
  const unassigned = signal(legacy);
  const results = computed(() =>
    [...new Set([...unassigned(), ...folders().flatMap((row) => row.found())])].sort(),
  );
  const report = signal<string[]>([]);
  const pending = signal<number | "other" | null>(null);
  const busy = () => pending() !== null;
  const note = signal(settingsError());
  const warning = signal(!!settingsError());
  const zh = chinese;
  if (initialPage() === "Updates") void task(() => checkRelease(zh()));
  const sample = Math.floor(Date.now() / 1000) - 7200;
  function patch(data: Partial<Settings>) {
    draft.set({ ...draft(), ...data });
  }
  async function task(work: () => Promise<void>, operation: number | "other" = "other") {
    if (busy()) return;
    pending.set(operation);
    note.set("");
    warning.set(false);
    try {
      await work();
    } catch (e) {
      warning.set(true);
      note.set(String(e));
    } finally {
      pending.set(null);
    }
  }
  async function verify() {
    const value = await detect(draft().tools);
    const info = await versions(value);
    report.set(
      names.map((key, i) =>
        draft().tools[key] || !value.paths[key] ? info[i] : info[i] + " · " + value.paths[key],
      ),
    );
    return value;
  }
  const snapshot = computed(() => {
    const scanResults: Record<string, string[]> = Object.create(null);
    for (const row of folders()) {
      const root = folderPath(row.path());
      if (root.startsWith("/") && !root.includes("\0"))
        scanResults[root] = [...new Set([...(scanResults[root] ?? []), ...row.found()])];
    }
    return { ...draft(), roots: Object.keys(scanResults), repositories: results(), scanResults };
  });
  let saved = snapshot(),
    savedCode = code();
  let writes = Promise.resolve();
  function save() {
    const next = snapshot(),
      prefs = code();
    const write = writes.then(async () => {
      if (prefs !== savedCode) {
        await saveCodeStyle(prefs);
        savedCode = prefs;
      }
      if (next === saved) return;
      const value = next.tools === saved.tools && runtime ? runtime : await detect(next.tools);
      await saveSettings(next, value);
      saved = next;
    });
    writes = write.catch(() => {});
    return write;
  }
  const close = () =>
    void task(async () => {
      await save();
      p.close();
    });
  cleanup(keymap.bind("escape", close));
  // 去掉末尾斜杠，避免同一目录因输入形式不同而重复扫描。
  function folderPath(input: string) {
    return input.trim().replace(/\/+$/, "") || (input.trim() ? "/" : "");
  }
  function changeFolder(row: ReturnType<typeof folderRow>, path: string) {
    if (folderPath(path) !== folderPath(row.path())) row.found.set([]);
    row.path.set(path);
  }
  async function search(row: ReturnType<typeof folderRow>) {
    const root = folderPath(row.path());
    const reply = await scan(root);
    row.path.set(root);
    row.found.set(reply.found);
    warning.set(!!reply.skipped || reply.limited);
    const messages = [zh() ? "扫描完成" : "Scan complete"];
    if (reply.skipped) messages.push(reply.skipped + (zh() ? " 个目录无法访问" : " inaccessible"));
    if (reply.limited) messages.push(zh() ? "已达扫描上限" : "Limit reached");
    note.set(messages.join(" · "));
  }
  effect(() => {
    if (snapshot() === saved && code() === savedCode) return;
    const timer = setTimeout(() => {
      void save().catch((error) => {
        warning.set(true);
        note.set(String(error));
      });
    }, 250);
    return () => clearTimeout(timer);
  });
  return (
    <View class="absolute inset-0 items-center justify-center" style={shade()}>
      <View
        class="flex-row overflow-hidden shadow-lg"
        style={{
          ...surface("panel"),
          width: Math.min(780, windowSize().width - 40),
          height: Math.min(540, windowSize().height - 48),
          backgroundColor: colors().toolbar,
        }}
      >
        <Navigation
          page={page()}
          disabled={typeof pending() === "number"}
          change={(v) => {
            page.set(v);
            note.set("");
          }}
        />
        <View class="flex-1">
          <View class="flex-1 px-5 pt-5 pb-3 gap-3">
            <Label bold size="title" text={t(page())} />
            <If when={page() === "General"}>
              <Scroll class="flex-1" style={{ marginRight: -20 }}>
                <View class="gap-3" style={{ paddingRight: 20 }}>
                  <Theme
                    value={draft().scheme}
                    change={(scheme) => {
                      patch({ scheme });
                      setColorScheme(scheme);
                    }}
                  />
                  <View class="px-4" style={card()}>
                    <View class="flex-row items-center py-3">
                      <Label grow text={t("Startup page")} />
                      <View style={{ width: 218 }}>
                        <Segments
                          label="Startup page"
                          options={["Welcome", "Repository"]}
                          value={draft().startupPage}
                          change={(v) =>
                            patch({ startupPage: v === "Welcome" ? "Welcome" : "Repository" })
                          }
                        />
                      </View>
                    </View>
                    <View class="flex-row items-center py-3" style={footer()}>
                      <Label grow text={zh() ? "界面语言" : "Language"} />
                      <View style={{ width: 218 }}>
                        <Segments
                          label="Language"
                          options={["English", "中文"]}
                          value={draft().language}
                          change={(v) => patch({ language: v as Settings["language"] })}
                        />
                      </View>
                    </View>
                    <View class="flex-row items-center py-3" style={footer()}>
                      <Label grow text={zh() ? "日期格式" : "Date format"} />
                      <View style={{ width: 300 }}>
                        <Segments
                          label="Date format"
                          options={["Compact", "Absolute", "Relative"]}
                          value={draft().date}
                          change={(v) => patch({ date: v as Settings["date"] })}
                        />
                      </View>
                    </View>
                  </View>
                  <View class="flex-row items-center px-1">
                    <Label
                      grow
                      size="meta"
                      tone="muted"
                      text={zh() ? "日期预览 · 本地时间" : "Date preview · Local time"}
                    />
                    <Label size="meta" mono text={formatDate(sample, false, draft().date)} />
                  </View>
                </View>
              </Scroll>
            </If>
            <If when={page() === "Appearance"}>
              <AppearancePage
                value={draft().appearance}
                change={(v) => {
                  appearance.set(v);
                  patch({ appearance: v });
                }}
              />
            </If>
            <If when={page() === "Editor"}>
              <EditorPage value={code()} change={changeCode} />
            </If>
            <If when={page() === "Diff viewer"}>
              <DiffPage value={code()} change={changeCode} />
            </If>
            <If when={page() === "Shortcuts"}>
              <Shortcuts value={draft().keys} change={(keys) => patch({ keys })} />
            </If>
            <If when={page() === "Git defaults"}>
              <GitPage value={draft().git} change={(git) => patch({ git })} />
            </If>
            <If when={page() === "Performance"}>
              <PerformancePage
                value={draft().performance}
                change={(performance) => patch({ performance })}
              />
            </If>
            <If when={page() === "Tools"}>
              <Scroll class="flex-1" style={{ marginRight: -20 }}>
                <View class="gap-3" style={{ paddingRight: 20 }}>
                  <Label
                    text={
                      zh()
                        ? "路径留空时使用系统工具。请只指定可信程序。"
                        : "Leave paths blank for system tools. Choose trusted executables only."
                    }
                    tone="muted"
                    size="meta"
                  />
                  <View class="p-3 gap-2" style={card()}>
                    <Each of={names}>
                      {(name, i) => (
                        <View class="gap-1">
                          <View class="flex-row gap-2 items-center">
                            <View style={{ width: 48 }}>
                              <Label
                                text={name() === "git" ? "Git" : name() === "node" ? "Node" : "npx"}
                              />
                            </View>
                            <Input
                              class="flex-1"
                              accessibilityLabel={name() + " path"}
                              value={draft().tools[name()]}
                              placeholder={"/path/to/" + name()}
                              onChange={(e) => {
                                report.set([]);
                                patch({ tools: { ...draft().tools, [name()]: e.value } });
                              }}
                              style={fieldStyle()}
                            />
                          </View>
                          <View style={{ paddingLeft: 56 }}>
                            <Label size="meta" tone="muted" text={report()[i()] ?? " "} />
                          </View>
                        </View>
                      )}
                    </Each>
                  </View>
                  <View class="flex-row justify-end gap-2">
                    <Button
                      label="Reset paths"
                      action={() => {
                        patch({ tools: system });
                        report.set([]);
                      }}
                    />
                    <Button
                      icon="RefreshCw"
                      label="Detect"
                      disabled={busy()}
                      action={() =>
                        void task(async () => {
                          await verify();
                        })
                      }
                    />
                  </View>
                </View>
              </Scroll>
            </If>
            <If when={page() === "Repositories"}>
              <View class="gap-2 p-3" style={{ ...card(), flexShrink: 1 }}>
                <View class="flex-row items-center">
                  <Label grow text={t("Scan folders")} bold />
                  <Button
                    compact
                    icon="Plus"
                    label="Add scan folder"
                    disabled={busy()}
                    action={() => folders.update((rows) => [...rows, folderRow("")])}
                  />
                </View>
                <Scroll style={{ maxHeight: 180, flexShrink: 1, marginRight: -12 }}>
                  <View class="gap-2" style={{ paddingRight: 12 }}>
                    <Each of={folders()}>
                      {(row, i) => (
                        <View class="flex-row gap-2 items-center">
                          <Input
                            class="flex-1"
                            accessibilityLabel={i() ? "Scan folder " + (i() + 1) : "Scan folder"}
                            placeholder="/Users/…/Projects"
                            readonly={busy()}
                            value={row().path()}
                            onChange={(e) => changeFolder(row(), e.value)}
                            style={fieldStyle()}
                          />
                          <Button
                            label="Browse…"
                            disabled={busy()}
                            action={() =>
                              void task(async () => {
                                const path = await chooseFolder();
                                if (path) changeFolder(row(), path);
                              })
                            }
                          />
                          <Button
                            label="Scan"
                            loading={pending() === row().id}
                            primary
                            disabled={busy() || !folderPath(row().path()).startsWith("/")}
                            action={() => void task(() => search(row()), row().id)}
                          />
                          <If when={folders().length > 1}>
                            <Button
                              compact
                              icon="X"
                              label={"Remove scan folder " + (i() + 1)}
                              disabled={busy()}
                              action={() =>
                                folders.update((rows) =>
                                  rows.filter((item) => item.id !== row().id),
                                )
                              }
                            />
                          </If>
                        </View>
                      )}
                    </Each>
                  </View>
                </Scroll>
              </View>
              <If
                when={results().length}
                else={
                  <Label
                    tone="muted"
                    size="meta"
                    text={t("Choose a project folder to find Git repositories.")}
                  />
                }
              >
                <View class="flex-row items-center">
                  <Label grow bold text={t("Repositories") + " · " + results().length} />
                  <Button
                    label="Clear scan"
                    disabled={busy()}
                    action={() => {
                      unassigned.set([]);
                      for (const row of folders()) row.found.set([]);
                    }}
                  />
                </View>
              </If>
              <List
                class="flex-1"
                each={results()}
                estimatedItemSize={34}
                keyExtractor={(row) => row}
              >
                {(path) => (
                  <View
                    class="flex-row items-center gap-2"
                    style={{ height: 34, borderTopWidth: 1, borderColor: colors().line }}
                  >
                    <Icon name="FolderGit2" color={colors().accent} />
                    <Label grow text={path()} size="meta" />
                    <Button
                      label="Open"
                      disabled={busy()}
                      action={() =>
                        void task(async () => {
                          await save();
                          p.close();
                          p.open(path());
                        })
                      }
                    />
                  </View>
                )}
              </List>
            </If>
            <If when={page() === "Updates"}>
              <Scroll class="flex-1" style={{ marginRight: -20 }}>
                <View class="gap-3" style={{ paddingRight: 20 }}>
                  <View class="p-4 gap-3" style={card()}>
                    <View class="flex-row items-center gap-3">
                      <Icon name="GitBranch" size={26} color={colors().accent} />
                      <View class="flex-1 gap-1">
                        <Label text={"GitUI  " + version} bold size="title" />
                        <Label
                          text={t("License") + " · MIT + No Claude"}
                          size="meta"
                          tone="muted"
                        />
                      </View>
                      <Button
                        label="Check for updates"
                        loading={checkingRelease()}
                        disabled={busy()}
                        action={() => void task(() => checkRelease(zh()))}
                      />
                    </View>
                    <View class="flex-row items-center gap-2" style={footer()}>
                      <Label text="GitHub" grow tone="muted" size="meta" />
                      <Button
                        label={repository}
                        icon="GitBranch"
                        disabled={busy()}
                        action={() => void task(openRepository)}
                      />
                    </View>
                    <View class="pt-3 gap-2" style={footer()}>
                      <Label text={zh() ? "自动检查更新" : "Automatically check for updates"} />
                      <Segments
                        label="Update frequency"
                        options={[...frequencies]}
                        value={draft().updates}
                        change={(value) => patch({ updates: value as Frequency })}
                      />
                    </View>
                  </View>
                  <Label
                    size="meta"
                    tone="muted"
                    text={
                      draft().updates === "Weekly"
                        ? zh()
                          ? "距上次检查满 7 天后的首次启动时检查。"
                          : "Checks on the first launch 7 days after the last check."
                        : draft().updates === "Never"
                          ? zh()
                            ? "仅手动检查更新。"
                            : "Only checks when you request it."
                          : zh()
                            ? "从程序坞重新打开窗口不会重复检查。"
                            : "Reopening a window from the Dock won’t check again."
                    }
                  />
                  <Licenses />
                </View>
              </Scroll>
            </If>
          </View>
          <View class="flex-row items-center px-4 py-3 gap-2" style={footer()}>
            <If
              when={[
                "Appearance",
                "General",
                "Editor",
                "Diff viewer",
                "Shortcuts",
                "Git defaults",
                "Performance",
              ].includes(page())}
            >
              <Button
                label="Restore defaults"
                disabled={busy()}
                action={() => {
                  if (page() === "Appearance") {
                    appearance.set(standard);
                    patch({ appearance: standard });
                  } else if (page() === "Editor") {
                    const { family, size, spacing, wrap, numbers, syntax } = codeDefaults;
                    changeCode({ family, size, spacing, wrap, numbers, syntax });
                  } else if (page() === "Diff viewer") {
                    const { mode, inline, context, ignore } = codeDefaults;
                    changeCode({ mode, inline, context, ignore });
                  } else if (page() === "Shortcuts") patch({ keys: defaultKeys });
                  else if (page() === "Git defaults") patch({ git: gitDefaults });
                  else if (page() === "Performance") patch({ performance: historyDefaults });
                  else {
                    setColorScheme("system");
                    patch({ scheme: "system", date: "Compact", language: "English" });
                  }
                }}
              />
            </If>
            <Label grow text={note()} tone={warning() ? "modified" : "muted"} size="meta" />
            <Button dialog label="Close" disabled={busy()} action={close} />
          </View>
        </View>
      </View>
    </View>
  );
}
