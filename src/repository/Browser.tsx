import { FeedbackContext } from "../ui/Feedback";
import { drainStorage } from "../settings/storage";
import { diagnostic } from "../diagnostics";
import { absoluteFolder, hostPath } from "../platform";
import { listNavigation, pickerEscape } from "../ui/listNavigation";
import { appName } from "../appInfo";
import { footer, Heading, shade, surface, dialogField } from "../ui/Dialog";
import { browserMenu, initialPage, pendingOpen } from "../settings/menu";
import { shortcut, settingsOpen } from "../settings/shortcuts";
import { uiFamily } from "../design/appearance";
import { checkOnLaunch } from "../settings/release";
import { t } from "../settings/i18n";
import { loadSettings, settings, settingsError } from "../settings/store";
import { SettingsPanel } from "../settings/SettingsPanel";
import { pendingWrite, Workbench } from "./workbench";
import { OpeningWorkspace, Workspace } from "./Workspace";
import { cleanup, computed, List, effect, Scroll, signal, Text, View } from "nsh";
import { Input, TitleBar } from "nsh/base";
import { colors, layout, type } from "../design/theme";
import { Application } from "nsh/desktop";
import { Git } from "../git/executor";
import { saveDraftFiles } from "./draftGuard";
import { Button, Label } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { chooseFolder, discover, recent, remember, repositoryPathKeys } from "./open";

// App 层关窗时把是否放行交给当前仓库会话，避免直接销毁未保存草稿。
export const exitGuard = signal<((proceed: () => void) => void) | null>(null);

export function Browser() {
  const preferences = settingsOpen;
  cleanup(() => preferences.set(false));
  function openPreferences(page = "General") {
    if (writing()) return;
    initialPage.set(page);
    preferences.set(true);
  }
  const session = signal<Workbench | null>(null);
  const current = () => session()?.repo;
  const paths = signal<string[]>([]);
  const picker = signal(false);
  const query = signal("");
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
  const pendingExit = signal<(() => void) | null>(null);
  const pendingCancel = signal<(() => void) | null>(null);
  const guardError = signal("");
  const guardBusy = signal(false);
  const closing = signal(false);
  const notify = FeedbackContext();
  // 会话销毁前统一拦截；写入进行中时拒绝离开，避免留下不确定的工作区状态。
  function guard(proceed: () => void, cancel?: () => void) {
    const w = session();
    if (w?.writing() || guardBusy() || closing() || pendingExit()) {
      if (w?.writing()) notify("Wait for the current operation to finish.");
      cancel?.();
      return;
    }
    if (!w || (!w.fileDrafts.size && !w.mergeDrafts.size)) {
      proceed();
      return;
    }
    pendingCancel.set(cancel ?? null);
    guardError.set("");
    pendingExit.set(proceed);
  }
  function requestExit(proceed: () => void, cancel?: () => void) {
    if (closing() || pendingExit()) return;
    guard(async () => {
      closing.set(true);
      try {
        await drainStorage();
        await diagnostic("window.closing");
      } catch (e) {
        diagnostic("settings.failed", { error: e });
        closing.set(false);
        notify(String(e), true);
        cancel?.();
        return;
      }
      if (!alive) return;
      closing.set(false);
      // 等待文件写入期间可能有新的快捷键操作，退出前再次核对仓库状态。
      guard(proceed, cancel);
    }, cancel);
  }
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
  function finishGuard(done: () => void) {
    pendingCancel.set(null);
    pendingExit.set(null);
    guardError.set("");
    done();
  }
  function cancelGuard() {
    if (guardBusy()) return;
    const cancel = pendingCancel();
    pendingCancel.set(null);
    pendingExit.set(null);
    guardError.set("");
    cancel?.();
  }
  function discardGuard() {
    const done = pendingExit(),
      w = session();
    if (!done || guardBusy() || w?.writing()) return;
    if (w) {
      w.fileDrafts.clear();
      w.mergeDrafts.clear();
    }
    finishGuard(done);
  }
  async function saveAllDrafts() {
    const w = session(),
      done = pendingExit();
    if (!w || !done || guardBusy() || w.writing()) return;
    guardBusy.set(true);
    guardError.set("");
    try {
      await saveDraftFiles(w);
      // 冲突草稿不自动写盘，需回到逐块解决视图确认。
      if (w.fileDrafts.size || w.mergeDrafts.size)
        throw Error(t("Resolve merge drafts in the conflict view before leaving."));
      guardBusy.set(false);
      finishGuard(done);
    } catch (e) {
      guardError.set(String(e));
    } finally {
      guardBusy.set(false);
    }
  }
  function save(next: string[]) {
    paths.set(next);
    remember(next).catch(() => error.set("Could not save recent repositories"));
  }
  async function activate(path: string) {
    if (closing() || settingsError() || writing() || !path || !alive) return;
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
        session.set(new Workbench(repo));
      }
      diagnostic("repository.ready", { ms: Date.now() - started });
      save([repo.root, ...paths().filter((p) => p !== repo.root)].slice(0, 20));
      picker.set(false);
      query.set("");
    } catch (e) {
      if (token === generation) {
        diagnostic("repository.failed", { error: e });
        error.set(String(e));
      }
    } finally {
      if (token === generation) {
        pending = undefined;
        busy.set(false);
      }
    }
  }
  // 工具检测与最近目录读取互不依赖。用户主动打开其他目录后不再恢复旧仓库。
  const startup = Promise.all([loadSettings(), recent().catch(() => null)]);
  void startup
    .then(async ([, items]) => {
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
    locked: writing,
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
  const term = () => query().trim().toLowerCase();
  const keys = signal<Map<string, string> | null>(null);
  effect(() => {
    const visible = (!starting() && !current()) || picker();
    const recent = paths(),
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
  const matches = (path: string) => path.toLowerCase().includes(term());
  const recentMatches = () => [...new Set(paths())].filter(matches);
  const scannedMatches = () => {
    if (paths().length && (!term() || !keys())) return [];
    const key = (path: string) => keys()?.get(path) ?? path;
    const seen = new Set(paths().map(key));
    const rows = settings().repositories.filter((path) => {
      const id = key(path);
      if (seen.has(id) || !matches(path)) return false;
      seen.add(id);
      return true;
    });
    return term() ? rows : rows.slice(0, 10);
  };
  const entries = computed(() => [...recentMatches(), ...scannedMatches()]);

  const nav = listNavigation(
    entries,
    (path) => path,
    () => (term() ? undefined : current()?.root),
  );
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
          picking={picker()}
          w={session()!}
          settings={() => openPreferences()}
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
            width: 470,
            maxHeight: "82%",
          }}
        >
          <View class="flex-row items-center gap-2">
            <Icon name="FolderGit2" size={22} color={colors().accent} />
            <Label
              text={current() ? t("Switch repository") : appName}
              size={current() ? "title" : "heading"}
              bold
              grow
            />
            <Button compact icon="Settings2" label="Settings" action={() => openPreferences()} />
            <Button primary icon="FolderOpen" label="Open Repository…" action={browse} />
          </View>
          <View class="flex-row items-center gap-2">
            <Input
              autoFocus
              onCompositionChange={(e) => {
                composing.set(e.composing);
              }}
              onKeyDown={(e) => {
                if (composing()) return;
                nav.move(e.key);
              }}
              accessibilityLabel="Repository path"
              class="flex-1"
              placeholder={t("Search or paste an absolute path")}
              value={query()}
              onChange={(e) => {
                query.set(e.value);
                nav.reset();
              }}
              onSubmit={() =>
                !composing() && openResult(absoluteFolder(query()) ? query() : (nav.active() ?? ""))
              }
              style={dialogField()}
            />
            <Button
              label="Open"
              disabled={!absoluteFolder(query()) || busy()}
              action={() => activate(query())}
            />
          </View>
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
          <If when={!entries().length}>
            <Label
              text={t(term() ? "No matching repositories" : "No recent repositories")}
              size="meta"
              tone="muted"
            />
          </If>
          <List
            style={{
              flexShrink: 1,
              height: Math.min(480, entries().length * 60 + (entries().length ? 44 : 0)),
            }}
            estimatedItemSize={54}
            each={entries()}
            keyExtractor={(path) => path}
            ref={(node) => nav.bind(node)}
            onViewableItemsChange={({ viewableItems }) => nav.visible(viewableItems)}
          >
            {(path) => {
              const recent = () => paths().includes(path());
              return (
                <View>
                  <If when={path() === (recent() ? recentMatches() : scannedMatches())[0]}>
                    <Label
                      text={t(recent() ? "Recent repositories" : "Scanned repositories")}
                      size="meta"
                      bold
                      tone="muted"
                    />
                  </If>
                  <View class="flex-row items-center gap-2 mb-0.5">
                    <View
                      class="flex-1 py-2 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
                      style={{
                        backgroundColor: path() === nav.active() ? colors().selected : undefined,
                      }}
                      role="button"
                      onPress={() => openResult(path())}
                    >
                      <Label text={path().split("/").pop()!} bold />
                      <Label text={path()} size="meta" tone="muted" />
                    </View>
                    <If when={current()?.root === path()}>
                      <Icon name="Check" size={14} color={colors().accent} />
                    </If>
                    <If when={recent()}>
                      <Button
                        compact
                        icon="X"
                        label="Forget repository"
                        action={() => save(paths().filter((p) => p !== path()))}
                      />
                    </If>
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
              <Button dialog label="Cancel" disabled={guardBusy()} action={cancelGuard} />
              <Button dialog label="Discard changes" disabled={guardBusy()} action={discardGuard} />
              <Button
                dialog
                primary
                label="Save all"
                disabled={guardBusy()}
                action={() => void saveAllDrafts()}
              />
            </View>
          </View>
        </>
      </If>
    </View>
  );
}
