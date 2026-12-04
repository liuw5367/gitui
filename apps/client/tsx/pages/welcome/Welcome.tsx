import { cleanup, effect, Overlay, Scroll, signal, untracked, View, windowSize } from "nsh";
import { Button as NativeButton } from "nsh/base";
import type { AppContentRef } from "app/native";
import { metrics } from "../../design/metrics";
import { AppButton } from "../../ui/Button";
import { Badge } from "../../ui/Badge";
import { CheckRow } from "../../ui/CheckRow";
import { AppField } from "../../ui/Field";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface RecentRepository {
  path: string;
  openedAt: number;
  branch: string;
  relativeTime: string;
}

interface CloneOptions {
  protocol: "https" | "ssh";
  branch: string;
  depth: number;
  recurseSubmodules: boolean;
  openAfterClone: boolean;
}

interface InitFiles {
  gitignore: boolean;
  readme: boolean;
  license: boolean;
}

interface WelcomeLabels {
  [key: string]: string;
  windowTitle: string;
  repositories: string;
  search: string;
  groupToday: string;
  groupWeek: string;
  groupScanned: string;
  groupEarlier: string;
  checkUpdates: string;
  cloneTitle: string;
  cloneSub: string;
  url: string;
  destination: string;
  choose: string;
  clone: string;
  cloneHint: string;
  noRecent: string;
  openFolder: string;
  cloneWorking: string;
  noRecentHint: string;
  scan: string;
  settingsEntry: string;
  moreActions: string;
  removeFromList: string;
  scanFound: string;
  branch: string;
  branchHint: string;
  depth: string;
  depthFull: string;
  depthOne: string;
  depthFifty: string;
  recurse: string;
  openAfterClone: string;
  gitignore: string;
  readme: string;
  license: string;
  missingUrl: string;
  missingDestination: string;
  missingDirectory: string;
  cloneCancelled: string;
  recentSummary: string;
  noMatch: string;
  noMatchHint: string;
  removeRepo: string;
  updateUnavailable: string;
  repositoryPath: string;
  openAction: string;
  repoName: string;
  initialBranch: string;
  initHint: string;
  missingPath: string;
  cloneHttpHint: string;
  cancel: string;
  close: string;
  open: string;
  settings: string;
  init: string;
}

interface WelcomeSnapshot {
  visible: boolean;
  modal: boolean;
  canDismiss: boolean;
  language: string;
  appName: string;
  query: string;
  selectedRepo: number | null;
  recent: RecentRepository[];
  scanned: string[];
  openPaths: string[];
  now: number;
  lastScanAt: number | null;
  form: "open" | "clone" | "init";
  openPath: string;
  openError: string | null;
  cloneUrl: string;
  cloneDestination: string;
  cloneError: string | null;
  cloneProgress: string;
  cloning: boolean;
  cloneOptions: CloneOptions;
  initPath: string;
  initName: string;
  initBranch: string;
  initError: string | null;
  initFiles: InitFiles;
  labels: WelcomeLabels;
}

const emptySnapshot: WelcomeSnapshot = {
  visible: false,
  modal: false,
  canDismiss: false,
  language: "en",
  appName: "Git Client",
  query: "",
  selectedRepo: null,
  recent: [],
  scanned: [],
  openPaths: [],
  now: 0,
  lastScanAt: null,
  form: "open",
  openPath: "",
  openError: null,
  cloneUrl: "",
  cloneDestination: "",
  cloneError: null,
  cloneProgress: "",
  cloning: false,
  cloneOptions: { protocol: "https", branch: "main", depth: 0, recurseSubmodules: true, openAfterClone: true },
  initPath: "",
  initName: "",
  initBranch: "main",
  initError: null,
  initFiles: { gitignore: false, readme: true, license: false },
  labels: {} as WelcomeLabels,
};

/** 从原有 Welcome 用例读取展示快照；所有 Git 和文件操作仍调用原 Rust 命令。 */
export function Welcome(props: { api: () => AppContentRef | undefined }) {
  const state = signal<WelcomeSnapshot>(emptySnapshot);
  const selectedIndex = signal<number | null>(null);
  const queryValue = signal("");
  const editing = signal(false);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (untracked(() => editing()) || loading) return;
      const controller = props.api();
      if (!controller) return;
      try {
        loading = true;
        const raw = await controller.snapshot();
        if (active && !untracked(() => editing()) && raw !== lastSnapshot) {
          const next = JSON.parse(raw) as WelcomeSnapshot;
          lastSnapshot = raw;
          state.set(next);
          queryValue.set(next.query);
          if (selectedIndex() === null && next.selectedRepo !== null) selectedIndex.set(next.selectedRepo);
        }
      } catch {
        // 启动或组件卸载附近的旧快照不覆盖当前界面。
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 400);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return <Each of={[state()]}>{() => {
  const current = state();
  // AppContent 先创建 Rust 快照并注入 theme.json；首个快照返回前不构造会读取主题的页面。
  if (!current.visible) return <View class="flex-1" />;
  const labels = current.labels;
  const setText = (field: string, value: string) => {
    if (field === "query") queryValue.set(value);
    props.api()?.setText(field, value);
  };
  const setFlag = (field: string, checked: boolean) => {
    state.update((previous) => field === "recurseSubmodules" || field === "openAfterClone"
      ? { ...previous, cloneOptions: { ...previous.cloneOptions, [field]: checked } }
      : { ...previous, initFiles: { ...previous.initFiles, [field]: checked } });
    props.api()?.setFlag(field, checked);
  };
  const setNumber = (field: string, value: number) => {
    state.update((previous) => ({ ...previous, cloneOptions: { ...previous.cloneOptions, depth: value } }));
    props.api()?.setNumber(field, value);
  };
  const run = (action: string) => props.api()?.action(action);
  const focusProps = { onFocus: () => editing.set(true), onBlur: () => editing.set(false) };
  const setForm = (form: WelcomeSnapshot["form"]) => {
    state.update((previous) => ({ ...previous, form, openError: null, cloneError: null, initError: null }));
    props.api()?.setForm(form);
  };
  const openRecent = (path: string) => props.api()?.openRecent(path);
  const close = () => props.api()?.closeWelcome();

  const repositoryRows = (group: string, paths: string[], ordered: string[], selected: number | null) => {
    if (paths.length === 0) return null;
    return (
      <View class="flex-col gap-1 pt-2">
        <AppText size="meta" tone="muted" class="px-2 uppercase">{group}</AppText>
        {paths.map((path) => {
          const recentRepo = current.recent.find((repo) => repo.path === path);
          const isOpen = current.openPaths.some((openPath) => openPath.toLocaleLowerCase() === path.toLocaleLowerCase());
          const isSelected = ordered[selected ?? -1] === path;
          return (
            <View key={path} class="flex-row items-center gap-1">
              <NativeButton
                onPress={() => openRecent(path)}
                selected={isSelected}
                accessibilityLabel={`${labels.openAction}: ${path}`}
                class="flex-1 flex-row items-center rounded-md bg-transparent px-2 text-left"
                style={{ minHeight: metrics.welcomeRepoRowHeight, backgroundColor: isSelected ? color("sel") : "transparent" }}
                hoverStyle={{ backgroundColor: color("hover") }}
                selectedStyle={{ backgroundColor: color("sel") }}
              >
                <View class="flex-1 min-w-0 flex-col gap-0.5">
                  <View class="flex-row items-center gap-2">
                    <AppText class="font-medium" numberOfLines={1}>{path.split("/").filter(Boolean).at(-1) ?? path}</AppText>
                    {isOpen ? <Badge tone="success">{labels.open}</Badge> : null}
                    {recentRepo?.branch ? <AppText size="meta" tone="secondary">{recentRepo.branch}</AppText> : null}
                  </View>
                  <AppText size="meta" tone="muted" numberOfLines={1}>{path}</AppText>
                </View>
                {recentRepo ? <AppText size="meta" tone="muted">{recentRepo.relativeTime}</AppText> : null}
              </NativeButton>
              {recentRepo ? (
                <AppButton
                  tone="ghost"
                  small
                  accessibilityLabel={`${labels.removeRepo.replace("%{name}", path)}`}
                  onPress={() => props.api()?.forgetRecent(path)}
                >
                  <AppText size="meta">×</AppText>
                </AppButton>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  const page = (
    <View class="flex-1 flex-col overflow-hidden" style={{ backgroundColor: color("content") }}>
      <View class="flex-row items-center justify-center border-b" style={{ height: metrics.titlebarHeight, borderColor: color("line"), backgroundColor: color("titlebar") }} windowDrag={!current.modal}>
        <AppText size="secondary" class="font-semibold">{current.modal ? labels.windowTitle : current.appName}</AppText>
      </View>
      <View class="flex-1 flex-row overflow-hidden">
      <View class="flex-col border-r" style={{ width: metrics.welcomeSidebarWidth, backgroundColor: color("sidebar"), borderColor: color("line") }}>
        <View class="flex-row items-center gap-2 border-b px-4" style={{ height: metrics.welcomeSidebarHeaderHeight, borderColor: color("sidebar-border") }}>
          <View class="flex-1 flex-col gap-1">
            <AppText size="secondary" class="font-semibold">{labels.repositories}</AppText>
            <AppText size="meta" tone="muted">
              {labels.recentSummary.replace("%{recent}", String(current.recent.length)).replace("%{open}", String(current.openPaths.length))}
            </AppText>
          </View>
          <AppButton small accessibilityLabel={labels.openFolder} onPress={() => run("chooseFolder")}>
            <AppText>＋</AppText>
          </AppButton>
        </View>
        <View class="px-3 py-2">
          <AppField
            label={undefined}
            defaultValue={current.query}
            placeholder={labels.search}
            accessibilityLabel={labels.search}
            {...focusProps}
            onChange={(event) => {
              setText("query", event.value);
              selectedIndex.set(null);
            }}
            onKeyPress={(event) => {
              const snapshot = state();
              const query = queryValue().trim().toLocaleLowerCase();
              const recent = snapshot.recent.filter((repo) => !query || repo.path.toLocaleLowerCase().includes(query));
              const identities = new Set(recent.map((repo) => repo.path.toLocaleLowerCase()));
              const scanned = query
                ? snapshot.scanned.filter((path) => path.toLocaleLowerCase().includes(query) && !identities.has(path.toLocaleLowerCase()))
                : [];
              const ordered = [...recent.map((repo) => repo.path), ...scanned];
              const selected = selectedIndex() ?? snapshot.selectedRepo;
              const key = event.key.toLocaleLowerCase();
              if (key === "arrowdown" || key === "down") selectedIndex.update((index) => Math.min((index ?? -1) + 1, Math.max(0, ordered.length - 1)));
              if (key === "arrowup" || key === "up") selectedIndex.update((index) => Math.max(0, (index ?? 0) - 1));
              if (key === "enter" && selected !== null && ordered[selected]) openRecent(ordered[selected]);
            }}
            class="flex-1"
          />
        </View>
        <Scroll class="min-h-0 flex-1 px-3 pb-3" contentStyle={{ gap: metrics.gapXs }}>
          <Each of={[`${queryValue()}|${selectedIndex() ?? ""}`]}>{() => {
          const query = queryValue().trim().toLocaleLowerCase();
          const recent = current.recent.filter((repo) => !query || repo.path.toLocaleLowerCase().includes(query));
          const identities = new Set(recent.map((repo) => repo.path.toLocaleLowerCase()));
          const scanned = query
            ? current.scanned.filter((path) => path.toLocaleLowerCase().includes(query) && !identities.has(path.toLocaleLowerCase()))
            : [];
          const ordered = [...recent.map((repo) => repo.path), ...scanned];
          const selected = selectedIndex() ?? current.selectedRepo;
          return recent.length === 0 && scanned.length === 0 ? (
            <View class="flex-col gap-2 rounded-md border p-3" style={{ backgroundColor: color("panel"), borderColor: color("line-soft") }}>
              <AppText size="secondary">{query ? labels.noMatch : labels.noRecent}</AppText>
              <AppText size="meta" tone="muted">{query ? labels.noMatchHint : labels.noRecentHint}</AppText>
              {!query ? <AppButton small onPress={() => run("scan")}><AppText>{labels.scan}</AppText></AppButton> : null}
            </View>
          ) : (
            <>
              {repositoryRows(labels.groupToday, recent.filter((repo) => bucket(repo.openedAt, current.now) === "today").map((repo) => repo.path), ordered, selected)}
              {repositoryRows(labels.groupWeek, recent.filter((repo) => bucket(repo.openedAt, current.now) === "week").map((repo) => repo.path), ordered, selected)}
              {repositoryRows(labels.groupEarlier, recent.filter((repo) => bucket(repo.openedAt, current.now) === "earlier").map((repo) => repo.path), ordered, selected)}
              {repositoryRows(labels.groupScanned, scanned, ordered, selected)}
            </>
          );
          }}</Each>
        </Scroll>
        <View class="flex-row gap-2 border-t p-3" style={{ borderColor: color("sidebar-border") }}>
          <AppButton tone="ghost" class="flex-1" onPress={() => run("settings")}><AppText>{labels.settingsEntry}</AppText></AppButton>
          <AppButton tone="ghost" class="flex-1" onPress={() => run("checkUpdates")}><AppText>{labels.checkUpdates}</AppText></AppButton>
        </View>
      </View>

      <Scroll class="min-h-0 flex-1" contentStyle={{ paddingTop: metrics.welcomeMainPadTop, paddingHorizontal: metrics.welcomeMainPadHorizontal, paddingBottom: metrics.welcomeMainPadBottom }}>
        <View class="mx-auto flex-col gap-5" style={{ maxWidth: metrics.welcomeMainMaxWidth }}>
          <View class="flex-col items-center gap-3 py-5">
            <View class="items-center justify-center rounded-xl" style={{ width: metrics.welcomeAppMark, height: metrics.welcomeAppMark, backgroundColor: color("blue") }}>
            <AppText class="font-semibold" tone="secondary">G</AppText>
            </View>
            <AppText size="title" class="font-semibold">{current.appName}</AppText>
            <AppText size="secondary" tone="secondary">{labels.noRecentHint}</AppText>
          </View>
          <View class="flex-col gap-4 rounded-xl border p-5" style={{ borderColor: color("line"), backgroundColor: color("panel") }}>
            <View class="flex-row gap-1 rounded-md p-1" style={{ backgroundColor: color("panel2") }}>
              {(["open", "clone", "init"] as const).map((form) => (
                <AppButton key={form} tone={current.form === form ? "secondary" : "ghost"} class="flex-1" selected={current.form === form} onPress={() => setForm(form)}>
                  <AppText>{form === "open" ? labels.openFolder : form === "clone" ? labels.clone : labels.init}</AppText>
                </AppButton>
              ))}
            </View>
            {current.form === "open" ? (
              <OpenForm state={current} labels={labels} focusProps={focusProps} setText={setText} setFlag={setFlag} setNumber={setNumber} run={run} />
            ) : current.form === "clone" ? (
              <CloneForm state={current} labels={labels} focusProps={focusProps} setText={setText} setFlag={setFlag} setNumber={setNumber} run={run} />
            ) : (
              <InitForm state={current} labels={labels} focusProps={focusProps} setText={setText} setFlag={setFlag} setNumber={setNumber} run={run} />
            )}
          </View>
          {current.cloning ? (
            <View class="self-end flex-row items-center gap-3 rounded-lg border px-4 py-2" style={{ borderColor: color("line"), backgroundColor: color("panel") }}>
              <AppText size="secondary">{current.cloneProgress || labels.cloneWorking}</AppText>
              <AppButton small onPress={() => run("cancelClone")}><AppText>{labels.cancel}</AppText></AppButton>
            </View>
          ) : null}
        </View>
      </Scroll>
      </View>
    </View>
  );

  if (!current.modal) return <View class="fixed inset-0 z-50">{page}</View>;
  const width = Math.min(metrics.welcomeModalWidth, windowSize().width - metrics.gapXl * 2);
  const height = Math.min(metrics.welcomeModalHeight, windowSize().height - metrics.gapXl * 2);
  return (
    <Overlay
      class="z-50 flex-1 items-center justify-center"
      style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color("overlay") }}
      onPressOutside={current.canDismiss ? close : undefined}
      onCancel={current.canDismiss ? close : undefined}
    >
      <View class="overflow-hidden rounded-xl border shadow-lg" style={{ width, height, borderColor: color("line-strong"), backgroundColor: color("panel") }}>
        <View class="absolute right-2 top-2 z-10">
          <AppButton small tone="ghost" accessibilityLabel={labels.close} disabled={!current.canDismiss} onPress={close}><AppText>×</AppText></AppButton>
        </View>
        {page}
      </View>
    </Overlay>
  );
  }}</Each>;
}

function OpenForm(props: FormProps) {
  return (
    <View class="flex-col gap-3">
      <AppText size="secondary" class="font-semibold">{props.labels.repositoryPath}</AppText>
      <View class="flex-row items-end gap-2">
      <AppField {...props.focusProps} label={props.labels.repositoryPath} defaultValue={props.state.openPath} placeholder="/path/to/repository" class="flex-1" onChange={(event) => props.setText("openPath", event.value)} onSubmit={() => props.run("open")} />
        <AppButton onPress={() => props.run("chooseFolder")}><AppText>{props.labels.choose}</AppText></AppButton>
      </View>
      {props.state.openError ? <AppText size="secondary" tone="danger" role="alert">{props.state.openError}</AppText> : null}
      <View class="flex-row justify-end gap-2">
        <AppButton tone="primary" onPress={() => props.run("open")}><AppText tone="secondary">{props.labels.openAction}</AppText></AppButton>
      </View>
    </View>
  );
}

function CloneForm(props: FormProps) {
  const options = props.state.cloneOptions;
  return (
    <View class="flex-col gap-3">
      <View class="flex-col gap-1"><AppText size="secondary" class="font-semibold">{props.labels.cloneTitle}</AppText><AppText size="meta" tone="muted">{props.labels.cloneSub}</AppText></View>
      <AppField {...props.focusProps} label={props.labels.url} defaultValue={props.state.cloneUrl} placeholder="https://example.com/owner/repository.git" onChange={(event) => props.setText("cloneUrl", event.value)} onSubmit={() => props.run("clone")} />
      <View class="flex-row items-end gap-2">
        <AppField {...props.focusProps} label={props.labels.destination} defaultValue={props.state.cloneDestination} placeholder="/path/to/parent-folder" class="flex-1" onChange={(event) => props.setText("cloneDestination", event.value)} onSubmit={() => props.run("clone")} />
        <AppButton onPress={() => props.run("chooseCloneDestination")}><AppText>{props.labels.choose}</AppText></AppButton>
      </View>
      <View class="flex-row items-end gap-3">
        <AppField {...props.focusProps} label={props.labels.branch} defaultValue={options.branch} placeholder={props.labels.branchHint} class="flex-1" onChange={(event) => props.setText("cloneBranch", event.value)} />
        <View class="flex-col gap-1">
          <AppText size="secondary" tone="secondary">{props.labels.depth}</AppText>
          <View class="flex-row gap-1">
            {([0, 1, 50] as const).map((depth) => (
              <AppButton key={depth} small tone={options.depth === depth ? "secondary" : "ghost"} selected={options.depth === depth} onPress={() => {
                props.setNumber("cloneDepth", depth);
              }}>
                <AppText>{depth === 0 ? props.labels.depthFull : depth === 1 ? props.labels.depthOne : props.labels.depthFifty}</AppText>
              </AppButton>
            ))}
          </View>
        </View>
      </View>
      <CheckRow label={props.labels.recurse} checked={options.recurseSubmodules} onChange={(checked) => props.setFlag("recurseSubmodules", checked)} />
      <CheckRow label={props.labels.openAfterClone} checked={options.openAfterClone} onChange={(checked) => props.setFlag("openAfterClone", checked)} />
      {props.state.cloneError ? <AppText size="secondary" tone="danger" role="alert">{props.state.cloneError}</AppText> : null}
      <View class="flex-row justify-end gap-2">
        <AppButton tone="primary" busy={props.state.cloning} disabled={props.state.cloning} onPress={() => props.run("clone")}><AppText tone="secondary">{props.state.cloning ? props.labels.cloneWorking : props.labels.clone}</AppText></AppButton>
      </View>
    </View>
  );
}

function InitForm(props: FormProps) {
  return (
    <View class="flex-col gap-3">
      <AppText size="secondary" class="font-semibold">{props.labels.repoName}</AppText>
      <View class="flex-row items-end gap-2">
        <AppField {...props.focusProps} label={props.labels.destination} defaultValue={props.state.initPath} placeholder="/path/to/new-repository" class="flex-1" onChange={(event) => props.setText("initPath", event.value)} onSubmit={() => props.run("init")} />
        <AppButton onPress={() => props.run("chooseInitFolder")}><AppText>{props.labels.choose}</AppText></AppButton>
      </View>
      <View class="flex-row gap-3">
        <AppField {...props.focusProps} label={props.labels.repoName} defaultValue={props.state.initName} placeholder="repository" class="flex-1" onChange={(event) => props.setText("initName", event.value)} />
        <AppField {...props.focusProps} label={props.labels.initialBranch} defaultValue={props.state.initBranch} placeholder="main" class="flex-1" onChange={(event) => props.setText("initBranch", event.value)} />
      </View>
      <AppText size="meta" tone="muted">{props.labels.initHint}</AppText>
      <CheckRow label={props.labels.gitignore} checked={props.state.initFiles.gitignore} onChange={(checked) => props.setFlag("gitignore", checked)} />
      <CheckRow label={props.labels.readme} checked={props.state.initFiles.readme} onChange={(checked) => props.setFlag("readme", checked)} />
      <CheckRow label={props.labels.license} checked={props.state.initFiles.license} onChange={(checked) => props.setFlag("license", checked)} />
      {props.state.initError ? <AppText size="secondary" tone="danger" role="alert">{props.state.initError}</AppText> : null}
      <View class="flex-row justify-end gap-2"><AppButton tone="primary" onPress={() => props.run("init")}><AppText tone="secondary">{props.labels.openAction}</AppText></AppButton></View>
    </View>
  );
}

interface FormProps {
  state: WelcomeSnapshot;
  labels: WelcomeLabels;
  focusProps: { onFocus: () => void; onBlur: () => void };
  setText: (field: string, value: string) => void;
  setFlag: (field: string, checked: boolean) => void;
  setNumber: (field: string, value: number) => void;
  run: (action: string) => void;
}

function bucket(openedAt: number, now: number): "today" | "week" | "earlier" {
  const days = Math.max(0, Math.floor(now / 86400) - Math.floor(openedAt / 86400));
  return days === 0 ? "today" : days <= 7 ? "week" : "earlier";
}
