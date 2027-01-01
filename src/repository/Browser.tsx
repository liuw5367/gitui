import { StatusBadge } from "../ui/StatusBadge";
import { repositoryStatus, badges } from "./repositoryStatus";
import { shortPath } from "../ui/shortPath";
import { Hint } from "../ui/Controls";
import * as Storage from "../settings/storage";
import { scan, scanPath } from "../settings/scan";
import { readWorkspace } from "./workspaceState";
import { FeedbackContext } from "../ui/Feedback";
import { exitController } from "./exit";
import { diagnostic } from "../diagnostics";
import { absoluteFolder, hostPath, repositoryKey, revealLabel } from "../platform";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { appName } from "../appInfo";
import { footer, Heading, shade, surface, dialogField } from "../ui/Dialog";
import { browserMenu, initialPage, pendingOpen } from "../settings/menu";
import { shortcut, settingsOpen } from "../settings/shortcuts";
import { uiFamily } from "../design/appearance";
import { checkOnLaunch } from "../settings/release";
import { t, chinese } from "../settings/i18n";
import { loadSettings, settings, settingsError } from "../settings/store";
import { SettingsPanel } from "../settings/SettingsPanel";
import { pendingWrite, Workbench } from "./workbench";
import { OpeningWorkspace, Workspace } from "./Workspace";
import { cleanup, computed, List, effect, Scroll, signal, Text, View } from "nsh";
import { Input, TitleBar } from "nsh/base";
import { colors, layout, type } from "../design/theme";
import { Application } from "nsh/desktop";
import { Git } from "../git/executor";
import { Button, Label, SelectControl } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { chooseFolder, discover, recent, remember, repositoryPathKeys } from "./open";
import { MenuTrigger } from "../ui/MenuTrigger";
import { buttonGroups } from "../ui/menu";
import { openDirectory, reveal } from "../reveal";

// App 层关窗时把是否放行交给当前仓库会话，避免直接销毁未保存草稿。
export const exitGuard = signal<((proceed: () => void) => void) | null>(null);

export function Browser() {
  const notify = FeedbackContext();
  const preferences = settingsOpen;
  cleanup(() => preferences.set(false));
  function openPreferences(page = "General") {
    if (writing()) return;
    initialPage.set(page);
    preferences.set(true);
  }
  const session = signal<Workbench | null>(null);
  const current = () => session()?.repo;
  const stars = signal<string[]>([]);
  const starKey = "favoriteRepositories.v1";
  const status = repositoryStatus();
  function star(path: string) {
    const next = stars().includes(path) ? stars().filter((x) => x !== path) : [path, ...stars()];
    stars.set(next);
    void Storage.setItem(starKey, JSON.stringify(next)).catch(() =>
      error.set("Could not save recent repositories"),
    );
    nav.reset();
  }
  const paths = signal<string[]>([]);
  const picker = signal(false);
  const query = signal("");
  const scannedHere = signal<string[] | null>(null);
  const scanning = signal(false);
  const scanRoot = () => scanPath(query().trim());
  let scanId = 0;
  function resetScan() {
    scanId++;
    scannedHere.set(null);
    scanning.set(false);
  }
  // 临时扫描只更新当前切换器。编辑输入或关闭窗口后忽略旧结果，不更改设置中的扫描目录。
  async function scanHere() {
    if (scanning() || busy() || !absoluteFolder(scanRoot())) return;
    const id = ++scanId;
    scanning.set(true);
    scannedHere.set([]);
    error.set("");
    nav.reset();
    try {
      const reply = await scan(scanRoot());
      if (!alive || id !== scanId) return;
      scannedHere.set(reply.found.sort());
      if (reply.skipped || reply.limited)
        error.set("Some folders were skipped or the scan limit was reached.");
    } catch (e) {
      if (alive && id === scanId) error.set(String(e));
    } finally {
      if (alive && id === scanId) scanning.set(false);
    }
  }
  const error = signal("");
  const writing = signal(false);
  const busy = signal(false);
  const starting = signal(true);
  let pending: Git | undefined;
  let alive = true;
  let generation = 0;
  cleanup(() => {
    alive = false;
    generation++;
    pending?.cancel();
  });
  const {
    guard,
    requestExit,
    closing,
    pendingExit,
    guardError,
    guardBusy,
    cancelGuard,
    discardGuard,
    saveAllDrafts,
    dispose,
  } = exitController(session, FeedbackContext());
  cleanup(dispose);
  const stopQuit = Application.on("quitRequest", () =>
    requestExit(
      () => Application.quit(),
      () => Application.cancelQuitRequest(),
    ),
  );
  exitGuard.set(requestExit);
  cleanup(() => {
    exitGuard.set(null);
    stopQuit();
  });
  function save(next: string[]) {
    paths.set(next);
    remember(next).catch(() => error.set("Could not save recent repositories"));
  }
  async function activate(path: string, linked = false) {
    if (closing() || settingsError() || writing() || !path || !alive) return;
    if (scanning()) resetScan();
    const token = ++generation;
    pending?.cancel();
    path = hostPath(path);
    const started = Date.now();
    diagnostic("repository.open");
    pending = new Git(path);
    busy.set(true);
    error.set("");
    try {
      const repo = await discover(path, pending);
      if (linked && repositoryKey(repo.root) !== repositoryKey(path))
        throw Error(t("Open a worktree root or initialize the submodule first."));
      const previous = pendingWrite(repo.root);
      if (previous) await previous;
      if (writing() || token !== generation || !alive) return;
      // 同一仓库也可能从子目录或别名打开，规范化后保留当前选区和工作台。
      if (current()?.root !== repo.root) {
        const allowed = await new Promise<boolean>((resolve) =>
          guard(
            () => resolve(true),
            () => resolve(false),
          ),
        );
        if (!allowed || token !== generation || !alive) return;
        const state = await readWorkspace(repo.root);
        if (writing() || token !== generation || !alive) return;
        const next = new Workbench(repo);
        next.repositoryPicker = picker;
        next.openLinked = (path) => {
          if (session() === next) void activate(path, true);
        };
        next.restoreWorkspace(state);
        session.set(next);
      }
      diagnostic("repository.ready", { ms: Date.now() - started });
      save(
        [repo.root, ...paths().filter((p) => repositoryKey(p) !== repositoryKey(repo.root))].slice(
          0,
          20,
        ),
      );
      picker.set(false);
      resetScan();
      query.set("");
    } catch (e) {
      if (token === generation) {
        diagnostic("repository.failed", { error: e });
        if (linked) session()?.errors.update((old) => ({ ...old, Open: String(e) }));
        else error.set(String(e));
      }
    } finally {
      if (token === generation) {
        pending = undefined;
        busy.set(false);
      }
    }
  }
  // 工具检测与最近目录读取互不依赖。用户主动打开其他目录后不再恢复旧仓库。
  const startup = Promise.all([
    loadSettings(),
    recent().catch(() => null),
    Storage.getItem(starKey).catch(() => null),
  ]);
  void startup
    .then(async ([, items, saved]) => {
      if (saved)
        try {
          const list = JSON.parse(saved);
          if (Array.isArray(list))
            stars.set(list.filter((x) => typeof x === "string" && absoluteFolder(x)));
        } catch {
          stars.set([]);
        }
      if (alive) void checkOnLaunch(settings().updates, settings().language === "中文");
      if (!alive || generation) return;
      if (!items) {
        error.set("Unable to read recent repositories");
        return;
      }
      paths.set(items);
      if (!settingsError() && items.length && settings().startupPage === "Repository")
        await activate(items[0]);
    })
    .finally(() => {
      if (alive) starting.set(false);
    });
  function cancelStartup() {
    generation++;
    pending?.cancel();
    pending = undefined;
    busy.set(false);
    starting.set(false);
  }
  async function browse() {
    if (writing()) return;
    resetScan();
    const token = ++generation;
    pending?.cancel();
    pending = undefined;
    busy.set(false);
    try {
      const path = await chooseFolder();
      await startup;
      if (token === generation) await activate(path);
    } catch (e) {
      if (token === generation) {
        diagnostic("repository.failed", { error: e });
        error.set(String(e));
      }
    }
  }
  function toggle() {
    if (starting() && !session()) {
      if (busy()) cancelStartup();
      return;
    }
    if (writing() && !picker()) return;
    generation++;
    pending?.cancel();
    pending = undefined;
    busy.set(false);
    resetScan();
    query.set("");
    error.set("");
    nav.reset();
    if (!picker()) session()?.rememberFocus();
    picker.set(!picker());
    if (!picker()) session()?.restoreFocus();
  }
  browserMenu.set({
    open: browse,
    preferences: openPreferences,
    locked: () => writing() || !!pendingExit() || (session() !== null && !session()!.canNavigate()),
    closeTab: () => {
      const w = session();
      if (preferences() || pendingExit() || picker()) return true;
      if (!w) return false;
      if (!w.canNavigate()) return true;
      if (!w.editorPath() || !w.closeActiveTab) return false;
      w.closeActiveTab();
      return true;
    },
    editing: () => !!session()?.editorPath(),
    recent: () => paths().map((path) => ({ label: path, onSelect: () => void activate(path) })),
  });
  cleanup(() => browserMenu.set(null));
  const requested = pendingOpen();
  pendingOpen.set(null);
  if (requested === "open") void browse();
  else if (requested) openPreferences(requested === "settings" ? "General" : requested);
  shortcut(
    "switcher",
    toggle,
    undefined,
    () => !pendingExit() && (picker() || (session()?.canNavigate() ?? true)),
  );
  const composing = pickerEscape(
    () => {
      if (picker()) toggle();
    },
    () => picker() && !preferences() && !pendingExit(),
  );
  const term = () => hostPath(query().trim()).toLowerCase();
  const keys = signal<Map<string, string> | null>(null);
  effect(() => {
    const visible = (!starting() && !current()) || picker();
    const recent = [...new Set([...stars(), ...paths()])],
      scanned = settings().repositories;
    if (!visible || !recent.length || !scanned.length) return;
    let active = true;
    keys.set(null);
    void repositoryPathKeys([...new Set([...recent, ...scanned])]).then(
      (resolved) => {
        if (active) keys.set(resolved);
      },
      () => {
        if (active) keys.set(new Map());
      },
    );
    return () => {
      active = false;
    };
  });
  const matches = (path: string) => hostPath(path).toLowerCase().includes(term());
  const filter = signal("All");
  const revision = signal(0);
  const filters = ["All", "Changes", "Ahead", "Behind", "Conflicts", "Unavailable"];
  const recentMatches = () => [...new Set([...stars(), ...paths()])].filter(matches);
  const scannedMatches = () => {
    const local = scannedHere();
    if (local) return local;
    if ((paths().length || stars().length) && ((!term() && filter() === "All") || !keys()))
      return [];
    const key = (path: string) => keys()?.get(path) ?? path;
    const seen = new Set([...stars(), ...paths()].map(key));
    const rows = settings().repositories.filter((path) => {
      const id = key(path);
      if (seen.has(id) || !matches(path)) return false;
      seen.add(id);
      return true;
    });
    return term() || filter() !== "All" ? rows : rows.slice(0, 10);
  };
  const candidates = computed(() => scannedHere() ?? [...recentMatches(), ...scannedMatches()]);

  const entries = computed(() => {
    const mode = filter();
    if (mode === "All") return candidates();
    const cache = status.cache();
    return candidates().filter((path) => {
      const info = cache.get(path);
      if (!info) return mode === "Unavailable" && info === null;
      return mode === "Changes"
        ? info.changed > 0
        : mode === "Ahead"
          ? info.ahead > 0
          : mode === "Behind"
            ? info.behind > 0
            : mode === "Conflicts" && info.conflicts > 0;
    });
  });
  const progress = computed(() =>
    filter() === "All" ? 0 : candidates().filter((path) => !status.cache().has(path)).length,
  );
  const visibleIndices = signal<number[]>([]);
  effect(() => {
    if (starting() || (current() && !picker())) {
      status.close();
      visibleIndices.set([]);
      return;
    }
    revision();
    const rows = candidates();
    const visible =
      filter() !== "All"
        ? rows
        : visibleIndices()
            .map((i) => rows[i])
            .filter(Boolean);
    let active = true;
    // 在响应式更新结束后启动进程，避免列表重新布局时销毁仍在读取的 Git 子进程。
    void Promise.resolve().then(() => {
      if (active) status.visible(visible);
    });
    return () => {
      active = false;
    };
  });
  const nav = listNavigation(
    entries,
    (path) => path,
    () => (term() ? undefined : current()?.root),
    composing,
  );
  const openTarget = () =>
    scannedHere() ? nav.active() : absoluteFolder(query()) ? query() : undefined;
  function openResult(path: string) {
    if (busy()) return;
    if (current()?.root === path && picker()) toggle();
    else void activate(path);
  }
  return (
    <View class="flex-1" style={{ backgroundColor: colors().sidebar }}>
      <If when={starting() && !session()}>
        <OpeningWorkspace name={paths()[0]?.split("/").pop() ?? ""} cancel={cancelStartup} />
      </If>
      <If when={!starting() && !session()}>
        <TitleBar accessibilityLabel="Welcome title bar" style={{ height: layout.toolbar }} />
      </If>
      <If when={!!session()}>
        <Workspace
          openLinked={(path) => void activate(path, true)}
          picking={picker()}
          w={session()!}
          settings={openPreferences}
          switcher={toggle}
          onWriting={(v) => writing.set(v)}
        />
      </If>
      <If when={picker() && current()}>
        <View class="absolute inset-0" onPress={toggle} />
      </If>
      <If when={!starting() && (!current() || picker())}>
        <View
          class="absolute self-center p-3 gap-2 shadow-lg"
          style={{
            ...surface("popover"),
            top: current() ? layout.toolbar : layout.toolbar + 12,
            left: current() ? layout.repositoryLeft : undefined,
            width: current() ? 400 : 470,
            maxHeight: current() ? "65%" : "82%",
          }}
        >
          <If when={!current()}>
            <View class="flex-row items-center gap-2">
              <Icon name="FolderGit2" size={22} color={colors().accent} />
              <Label text={appName} size={"heading"} bold grow />
              <Button compact icon="Settings2" label="Settings" action={() => openPreferences()} />
              <Button primary icon="FolderOpen" label="Open Repository…" action={browse} />
            </View>
          </If>
          <View class="flex-row items-center gap-2">
            <Input
              autoFocus
              onCompositionChange={(e) => {
                composing.set(e.composing);
              }}
              onFocus={nav.onFocus}
              onBlur={nav.onBlur}
              accessibilityLabel="Repository path"
              class="flex-1"
              placeholder={t("Search or paste an absolute path")}
              value={query()}
              onChange={(e) => {
                if (scannedHere()) error.set("");
                resetScan();
                query.set(e.value);
                nav.reset();
              }}
              onSubmit={() =>
                !composing() && !scanning() && openResult(openTarget() ?? nav.active() ?? "")
              }
              style={dialogField()}
            />
            <If when={current()}>
              <Button compact icon="FolderOpen" label="Open Repository…" action={browse} />
            </If>
            <If when={absoluteFolder(scanRoot())}>
              <Button
                label="Scan"
                loading={scanning()}
                disabled={busy() || scanning()}
                action={() => void scanHere()}
              />
            </If>
            <Button
              compact={!!current()}
              icon={current() ? "ArrowRight" : undefined}
              label="Open"
              disabled={!openTarget() || busy() || scanning()}
              action={() => openResult(openTarget() ?? "")}
            />
            <SelectControl
              compact
              label="Repository status"
              width={filter() === "All" ? (chinese() ? 86 : 62) : 100}
              popupWidth={142}
              value={filter()}
              items={filters.map((value, i) => ({
                value,
                title: chinese()
                  ? ["全部状态", "有改动", "领先", "落后", "有冲突", "不可用"][i]
                  : value,
              }))}
              change={(v) => {
                filter.set(v);
                nav.reset();
              }}
            />
            <Button
              compact
              icon="RefreshCw"
              label={chinese() ? "刷新仓库状态" : "Refresh repository status"}
              action={() => {
                status.close();
                status.cache.set(new Map());
                revision.update((n) => n + 1);
              }}
            />
          </View>
          <If when={filter() !== "All"}>
            <Label
              size="meta"
              tone="muted"
              text={
                entries().length +
                " / " +
                candidates().length +
                (progress() ? " · " + t("Loading…") + " " + progress() : "")
              }
            />
          </If>
          <If when={busy()}>
            <Label text={t("Opening repository…")} tone="muted" />
          </If>
          <If when={settingsError() || error()}>
            <View selectable>
              <Text
                style={{ color: colors().negative, fontFamily: uiFamily(), fontSize: type.meta }}
              >
                {settingsError() || t(error())}
              </Text>
            </View>
          </If>
          <If when={!scanning() && !progress() && !entries().length}>
            <Label
              text={t(
                term() || filter() !== "All"
                  ? "No matching repositories"
                  : "No recent repositories",
              )}
              size="meta"
              tone="muted"
            />
          </If>
          <List
            testID="repository-results"
            style={{
              flexShrink: 1,
              // 滚动条延伸到弹窗右侧内边距，列表项保留对应空间。
              marginRight: -layout.pickerGutter,
              height: Math.min(
                current() ? 340 : 480,
                entries().length * (current() ? 48 : 60) +
                  (entries().length ? (current() ? 30 : 60) : 0),
              ),
            }}
            estimatedItemSize={current() ? 46 : 54}
            each={entries()}
            keyExtractor={(path) => path}
            ref={(node) => nav.bind(node)}
            onViewableItemsChange={({ viewableItems }) => {
              nav.visible(viewableItems);
              visibleIndices.set(viewableItems.map((row) => row.index));
            }}
          >
            {(path) => {
              const starred = () => stars().includes(path());
              const recent = () => !scannedHere() && (starred() || paths().includes(path()));
              const info = () => status.cache().get(path());
              return (
                <View style={{ paddingRight: layout.pickerGutter }}>
                  <If
                    when={
                      path() ===
                      entries().find(
                        (item) =>
                          (!scannedHere() && (stars().includes(item) || paths().includes(item))) ===
                          recent(),
                      )
                    }
                  >
                    <View class="py-1">
                      <Label
                        text={t(recent() ? "Recent repositories" : "Scanned repositories")}
                        size="meta"
                        bold
                        tone="muted"
                      />
                    </View>
                  </If>
                  <View
                    class="flex-row items-center mb-0.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                    style={{
                      backgroundColor: path() === nav.active() ? colors().selected : undefined,
                    }}
                  >
                    <Button
                      compact
                      icon={starred() ? "StarFilled" : "Star"}
                      label={starred() ? "Remove favorite" : "Add favorite"}
                      action={() => star(path())}
                    />
                    <View
                      tooltip={<Hint literal label={path()} />}
                      class={current() ? "flex-1 py-1 pr-2" : "flex-1 py-2 pr-2"}
                      role="button"
                      onPress={() => openResult(path())}
                    >
                      <View class="flex-row gap-2 items-center">
                        <View class="flex-row items-center gap-1 flex-1 min-w-0">
                          <Label text={shortPath(path().split("/").pop()!, 24)} bold />
                          <If when={current()?.root === path()}>
                            <Icon name="Check" size={14} color={colors().accent} />
                          </If>
                        </View>
                        <If when={info()}>
                          {(s) => (
                            <>
                              <Label size="meta" tone="muted" text={shortPath(s().branch, 19)} />
                              <View class="flex-row items-center gap-1.5">
                                <Each of={badges(s())}>
                                  {(badge) => (
                                    <StatusBadge tone={badge().tone} text={badge().text} />
                                  )}
                                </Each>
                              </View>
                            </>
                          )}
                        </If>
                        <If when={info() === null}>
                          <Label size="meta" tone="negative" text={t("Unavailable")} />
                        </If>
                      </View>
                      <Label text={shortPath(path(), 56)} size="meta" tone="muted" />
                    </View>
                    <MenuTrigger
                      icon="Ellipsis"
                      accessibilityLabel="Repository actions"
                      items={buttonGroups(
                        [
                          { id: "reveal", label: t(revealLabel) },
                          { id: "open", label: t("Open path") },
                        ],
                        recent() ? [{ id: "remove", label: t("Remove from recent") }] : [],
                      )}
                      onSelect={(event) => {
                        const item = path();
                        if (event.id === "remove") {
                          if (stars().includes(item)) star(item);
                          save(paths().filter((p) => p !== item));
                        } else {
                          const operation =
                            event.id === "reveal" ? reveal([item]) : openDirectory(item);
                          void operation.catch((error) => notify(String(error), "error"));
                        }
                      }}
                    />
                  </View>
                </View>
              );
            }}
          </List>
        </View>
      </If>
      <If when={preferences()}>
        <SettingsPanel close={() => preferences.set(false)} open={(path) => void activate(path)} />
      </If>
      <If when={closing()}>
        <View class="absolute inset-0" onPress={() => {}} />
      </If>
      <If when={!!pendingExit()}>
        <>
          <View class="absolute inset-0" style={shade()} onPress={cancelGuard} />
          <View
            testID="draft-guard"
            class="absolute self-center gap-3 shadow-lg shrink"
            style={{ ...surface(), width: 480, maxHeight: "78%" }}
          >
            <Heading icon="CircleAlert" text={t("Unsaved drafts")} tone="negative" />
            <Label text={t("Leaving this repository will discard unsaved work.")} tone="muted" />
            <Scroll class="shrink">
              <View class="gap-1.5">
                <Each of={[...(session()?.fileDrafts.keys() ?? [])]}>
                  {(path) => (
                    <View class="flex-row items-center gap-2">
                      <Icon name="File" size={13} color={colors().modified} />
                      <Label text={path()} size="meta" grow />
                    </View>
                  )}
                </Each>
                <If when={!!session()?.mergeDrafts.size}>
                  <Label
                    text={t("Conflict drafts must be confirmed in the conflict view.")}
                    size="meta"
                    tone="modified"
                  />
                  <Each of={[...(session()?.mergeDrafts.keys() ?? [])]}>
                    {(path) => (
                      <View class="flex-row items-center gap-2">
                        <Icon name="GitMerge" size={13} color={colors().modified} />
                        <Label text={path()} size="meta" grow />
                      </View>
                    )}
                  </Each>
                </If>
              </View>
            </Scroll>
            <If when={guardError()}>
              <Label text={guardError()} tone="negative" size="meta" />
            </If>
            <View class="flex-row items-center justify-end gap-2" style={footer()}>
              <Button
                dialog
                label="Cancel"
                dialogKey="escape"
                disabled={guardBusy()}
                action={cancelGuard}
              />
              <Button dialog label="Discard changes" disabled={guardBusy()} action={discardGuard} />
              <If when={!!session()?.fileDrafts.size}>
                <Button
                  dialog
                  primary
                  dialogKey="enter"
                  label={session()?.mergeDrafts.size ? "Save files" : "Save all"}
                  disabled={guardBusy()}
                  action={() => void saveAllDrafts()}
                />
              </If>
            </View>
          </View>
        </>
      </If>
    </View>
  );
}
