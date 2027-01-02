import { buttonGroups } from "../ui/menu";
import { FileNavigation } from "./FileNavigation";
import { DocumentModes, type DocumentMode } from "../ui/files/DocumentModes";
import { VersionActions } from "../ui/files/VersionActions";
import { svgPath } from "../ui/diff/SvgPreview";
import { RenderedPreview } from "../ui/diff/RenderedPreview";
import { markdownPath } from "../ui/files/Markdown";
import { targets } from "../git/media";
import { MenuTrigger } from "../ui/MenuTrigger";
import { ExternalStatusActions } from "../ui/files/ExternalFileActions";
import { diffSearch } from "./DiffSearch";
import { DiffToolbar, PreviewButton } from "./DiffToolbar";
import { localVersionActions, versionGroups } from "./VersionView";
import { Filters } from "./Filters";
import { Hint } from "../ui/Controls";
import { command } from "../settings/commands";
import { shortcut, settingsOpen } from "../settings/shortcuts";
import { saveCodeStyle } from "../settings/code";
import { t } from "../settings/i18n";
import { ConflictHeaderTools, ConflictViewer, conflictHeader } from "./ConflictViewer";
import { MergeHeaderTools, mergeHeader } from "./MergeViewer";
import {
  ImagePreview,
  ImageViewBar,
  mediaDescription,
  type ImageView,
} from "../ui/diff/ImagePreview";
import { diffActions } from "./DiffActions";
import type { Preview as PreviewData } from "../git/media";
import { shortSha, type Change } from "../git/parse";
import { splitPreference } from "../ui/split";
import { diffStyles } from "../ui/diff/display";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { ChangeStats } from "../ui/files/ChangeStats";
import { binaryMeta } from "../ui/files/editorStatus";
import { StatusBar } from "../ui/files/StatusBar";
import { navigation } from "../ui/diff/navigation";
import { cleanup, computed, effect, untracked, signal, View } from "nsh";
import { DiffView, Editor } from "nsh/base";
import { colors, transition } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { CopyPath } from "../ui/Copy";
import { Timeline } from "./Timeline";
import type { Workbench } from "./workbench";

function versionItems(file: Change) {
  const groups = versionGroups(file);
  const item = (id: string) => ({ id, label: t(id) });
  return buttonGroups(
    groups.comparisons.map(item),
    groups.annotations.map(item),
    groups.restore.map((id) => ({ ...item(id), destructive: true })),
  );
}

export function Viewer(p: { w: Workbench }) {
  const width = signal(800);
  const height = signal(600);
  const ratio = splitPreference("layout.historyRatio", 0.5, 0.15, 0.85);
  const top = () => Math.max(135, Math.min(height() - 154, height() * ratio.value()));
  const pending = () => p.w.holdDiff() && !p.w.active() && p.w.busy().includes("Details");
  return (
    <View
      class="flex-1"
      onLayout={(e) => {
        width.set(e.bounds.size.width);
        height.set(e.bounds.size.height);
      }}
    >
      <View
        class="overflow-hidden"
        onFocusIn={() => p.w.diffFocused.set(false)}
        onTouchStart={() => p.w.diffFocused.set(false)}
        style={{
          height: !p.w.active() && !pending() ? height() : p.w.full() || p.w.reading() ? 0 : top(),
        }}
      >
        <Timeline w={p.w} />
      </View>
      <Each of={[p.w]}>
        {(item) => <Preview w={item()} width={width} height={height} ratio={ratio} top={top} />}
      </Each>
    </View>
  );
}

function Preview(p: {
  w: Workbench;
  width: () => number;
  height: () => number;
  top: () => number;
  ratio: ReturnType<typeof splitPreference>;
}) {
  const { width, height, ratio, top } = p;
  const w = p.w;
  const net = () => w.stagingDiff() != null;
  const loadingNet = () => !net() && w.busy().includes("Staging Diff");
  const parts = computed(() => {
    if (!net()) return [];
    const file = w.active();
    const patch = w.preview().patch;
    const other = w.otherDiff();
    // 另一侧读取失败时不能把缺失补丁当成没有改动。
    if (other && !other.preview.patch) return [];
    return [
      ...(file && patch ? [{ file, patch }] : []),
      ...(other?.preview.patch ? [{ file: other.file, patch: other.preview.patch }] : []),
    ];
  });
  const preview = computed<PreviewData>(() => {
    const patch = w.stagingDiff();
    if (patch != null) return { patch, message: "No text changes" };
    return loadingNet() ? {} : w.preview();
  });
  const file = w.active;
  const rendered = signal(false);
  const mediaView = signal<ImageView | null>(null);
  const canPreview = () =>
    !snapshot() && !!sources().length && !!(preview().patch || preview().text);
  const snapshotMode = signal<DocumentMode>("Preview");
  effect(() => {
    w.preview();
    rendered.set(false);
    snapshotMode.set("Preview");
  });
  const sources = computed(() => {
    const row = file();
    if (
      !row ||
      row.source === "conflict" ||
      row.mode === "120000" ||
      row.submodule ||
      (!markdownPath(row.path) && !svgPath(row.path))
    )
      return [];
    const revision = row.revision ?? w.selected();
    // 暂存模式合并补丁显示 HEAD 到磁盘的净变化，渲染时沿用相同端点。
    if (net())
      return [
        ...(w.headSha()
          ? [{ label: "HEAD", ref: w.headSha()!, path: row.oldPath ?? row.path }]
          : []),
        { label: "Working Tree", path: row.path },
      ];
    return targets(row, revision).map((target) =>
      row.object && revision ? { ...target, ref: revision.sha } : target,
    );
  });
  const snapshot = () =>
    !!file()?.object &&
    !!preview().text &&
    sources().length === 1 &&
    markdownPath(file()?.path ?? "");
  const snapshotSplit = () => snapshotMode() === "Split" && width() >= 630;
  const patch = () => (rendered() ? undefined : preview().patch);
  const covered = () => w.editorPath() !== null || !!w.version();
  const shortcutEnabled = () =>
    !rendered() &&
    !covered() &&
    !w.historyMerge() &&
    !w.stashAction() &&
    !w.filtering() &&
    !w.review() &&
    !w.lines();
  function externalFallback() {
    const change = file();
    if (
      !change ||
      change.status === "D" ||
      change.submodule ||
      (change.source !== "work" && change.source !== "untracked")
    )
      return false;
    const result = preview();
    if (result.media?.length) return result.media.every((side) => !side.src);
    return [
      "Binary file",
      "Diff exceeds preview limit",
      "Too many lines to preview",
      "Line too long to preview",
      "Non-UTF-8 content · preview unavailable",
    ].includes(result.message ?? "");
  }
  function sides() {
    const change = file();
    if (change?.range)
      return [change.range.from?.label ?? "Working Tree", change.range.to?.label ?? "Working Tree"];
    const revision = change?.revision ?? w.selected();
    if (change?.source === "commit" && revision) {
      const parent = revision.parents[0];
      return [parent ? shortSha(parent) : "Empty", shortSha(revision.sha)];
    }
    if (change?.source === "index") return [w.headSha() ? "HEAD" : "Empty", "Index"];
    if (change?.baseline) return [w.headSha() ? "HEAD" : "Empty", "Working Tree"];
    return [change?.source === "untracked" ? "Empty" : "Index", "Working Tree"];
  }
  function restoreActions() {
    const file = w.active();
    if (!file) return;
    if (w.diffOptions().ignore) save({ ignore: false });
    else if (w.expandedDiff()) w.showFile(file);
  }
  const actions = diffActions(w, file, patch, shortcutEnabled, restoreActions, parts, net);
  const { Floating, HeaderActions } = actions;
  const nav = navigation((message) => w.errors.update((errors) => ({ ...errors, Diff: message })));
  effect(() => {
    if (covered() || !patch()) {
      nav.reset();
      actions.reset();
    }
  });
  effect(() => {
    w.diffHunk = nav.current() ?? undefined;
    const index = w.restoreHunk();
    if (index !== null && nav.stats().hunks) {
      w.restoreHunk.set(null);
      nav.go(Math.min(index, nav.stats().hunks - 1));
    }
  });
  const {
    searchOpen,
    SearchBar,
    open: findChange,
  } = diffSearch(
    patch,
    actions.hunks,
    nav,
    () => !settingsOpen() && w.canNavigate() && shortcutEnabled() && w.diffFocused(),
  );
  // 原生 Diff 拖选时未必触发焦点事件。更换文件或补丁后让查找回到历史。
  effect(() => {
    file();
    patch();
    w.diffFocused.set(false);
  });
  cleanup(() => w.diffFocused.set(false));
  const showHistory = () =>
    !w.selectedStash() &&
    (!file()?.range || !!file()?.range?.to) &&
    file()?.source !== "untracked" &&
    file()?.source !== "conflict" &&
    !file()?.submodule &&
    !mergeHeader();
  const compactNav = () =>
    width() < 650 &&
    !covered() &&
    !mergeHeader() &&
    w.fileNavigationOrder().length > 1 &&
    w.fileNavigationOrder().some((f) => f.path === file()?.path);
  const narrowToolbar = () => width() < 760;
  const canJump = () => w.canNavigate() && shortcutEnabled() && !!patch();
  const tracked = () => w.canNavigate() && !covered() && !!file() && showHistory();
  command("fileHistory", () => w.follow(file()), tracked);
  command(
    "compareFile",
    () => w.inspectVersion(file()!, "Compare with Working Tree"),
    () => tracked() && file()?.source === "commit",
  );
  command(
    "blame",
    () => {
      const mode = "Annotate with Git Blame";
      if (file()?.source === "commit") w.inspectVersion(file()!, mode);
      else w.compareLocal(file()!, mode);
    },
    () =>
      tracked() &&
      !file()?.binary &&
      file()?.status !== "D" &&
      (file()?.source === "commit" || !!w.headSha()),
  );
  command("findDiff", findChange, canJump);
  shortcut("next", () => void nav.jump(true), { when: "notEditing" }, canJump);
  shortcut("previous", () => void nav.jump(false), { when: "notEditing" }, canJump);
  const options = w.diffOptions;
  let previous = options(),
    alive = true;
  cleanup(() => {
    alive = false;
  });
  effect(() => {
    const next = options();
    const reload = next.context !== previous.context || next.ignore !== previous.ignore;
    previous = next;
    untracked(() => {
      const file = w.active();
      if (file && !file.object && (reload || (next === defaults && w.expandedDiff())))
        w.showFile(file);
    });
  });
  function save(change: Partial<Preferences>) {
    void saveCodeStyle(change === defaults ? defaults : { ...options(), ...change }).catch(() => {
      if (alive) w.errors.update((e) => ({ ...e, DiffSettings: "Could not save Diff settings" }));
    });
  }
  function linePart() {
    if (net()) {
      if (!w.otherDiff()) return parts()[0];
      const selected = actions.selectedPart();
      return (
        selected &&
        parts().find(({ file, patch }) => file === selected.file && patch === selected.patch)
      );
    }
    const file = w.active();
    const patch = preview().patch;
    return file && patch ? { file, patch } : undefined;
  }
  const maySelectLines = () => {
    const file = actions.selectedPart()?.file ?? w.active();
    return file?.status === "M" && (file.source === "index" || file.source === "work");
  };
  function canSelectLines() {
    return (
      !w.expandedDiff() &&
      maySelectLines() &&
      !!linePart() &&
      !options().ignore &&
      !w.writing() &&
      !w.pending() &&
      !w.review() &&
      !w.lines()
    );
  }
  const pending = () => w.holdDiff() && !w.active() && w.busy().includes("Details");
  function DiffPane(p: { error?: string }) {
    const geometry = () => options().size + ":" + options().mode;
    const renderKey = computed(() =>
      net()
        ? JSON.stringify([file()?.path, patch(), geometry()])
        : { file: file(), patch: patch(), geometry: geometry() },
    );
    function reloadImage(zoom: number) {
      const selected = w.active();
      if (selected) w.showFile(selected, false, zoom);
    }
    return (
      <View class="flex-1 min-h-0">
        <If when={preview().text}>
          {/* 字号变化后重建只读原生视图，让语法着色按新字体重新排版。 */}
          <Each of={[options().size]}>
            {(size) => (
              <Editor
                class="flex-1"
                readOnly
                language={file()?.path}
                value={preview().text}
                fontFamily={options().family}
                fontSize={size()}
                lineHeight={size() + options().spacing}
                lineNumbers={options().numbers}
                highlighting={options().syntax}
                softWrap={options().wrap}
              />
            )}
          </Each>
        </If>
        <If when={preview().conflict}>
          {(conflict) => <ConflictViewer w={w} conflict={conflict()} save={save} />}
        </If>
        <If when={preview().media}>
          {(files) => (
            <ImagePreview
              files={files()}
              initial={preview().zoom ?? -1}
              reload={reloadImage}
              chrome={false}
              onView={(view) => mediaView.set(view)}
            />
          )}
        </If>
        <If when={!covered() && !preview().conflict && !preview().text && !preview().media}>
          <If
            when={preview().patch}
            else={
              <View class="flex-1 items-center justify-center px-4">
                <Label
                  text={p.error || t(preview().message || "Loading diff…")}
                  tone={p.error ? "negative" : "muted"}
                />
              </View>
            }
          >
            <If when={options().mode === "Split" && !net()}>
              <View
                class="flex-row items-center px-2"
                style={{ height: 21, backgroundColor: colors().sidebar }}
              >
                <Label text={t(sides()[0])} size="small" tone="muted" grow />
                <Label text={t(sides()[1])} size="small" tone="muted" grow />
              </View>
            </If>
            <View
              class="flex-1 flex-row overflow-hidden"
              onTouchStart={() => w.diffFocused.set(true)}
              onLayout={(e) => actions.size.set(e.bounds.size)}
              onMouseMove={(e) => {
                if (!e.pressedButton) actions.hover(e.position.y);
              }}
              onMouseLeave={actions.leave}
            >
              <If when={actions.rail()}>
                <View style={{ width: 22, backgroundColor: colors().sidebar }} />
              </If>
              <Each of={[renderKey()]}>
                {() => (
                  <DiffView
                    onMouseUp={() => w.diffFocused.set(true)}
                    accessibilityLabel="Code diff"
                    onFocusIn={() => w.diffFocused.set(true)}
                    onFocusOut={() => w.diffFocused.set(false)}
                    selectLineOnPress
                    onLineSelectionChange={(e) => actions.line(e.range)}
                    onHunkBoundsChange={(e) => actions.bounds.set(e.hunkBounds)}
                    ref={(node) => {
                      actions.attach(node);
                      nav.attach(
                        node,
                        JSON.stringify([
                          net() ? "net" : file()?.source,
                          file()?.path,
                          file()?.range,
                          net() ? null : (file()?.revision?.sha ?? w.selected()?.sha),
                        ]),
                        geometry() +
                          ":" +
                          options().wrap +
                          ":" +
                          options().context +
                          ":" +
                          w.expandedDiff(),
                      );
                    }}
                    onScroll={(e) => {
                      actions.scroll(e.offset.y);
                      nav.scroll(e.offset.y, e.size.height, e.contentSize.height);
                    }}
                    contextLines={w.expandedDiff() ? 2097152 : options().context}
                    class="flex-1"
                    patch={preview().patch}
                    styles={diffStyles()}
                    language={file()?.path}
                    inline={options().inline}
                    lineNumbers={options().numbers}
                    highlighting={options().syntax}
                    softWrap={options().wrap}
                    fontFamily={options().family}
                    fontSize={options().size}
                    lineHeight={options().size + options().spacing}
                    layout={options().mode === "Split" ? "split" : "unified"}
                  />
                )}
              </Each>
              <View style={{ width: 9, backgroundColor: colors().toolbar }}>
                <Each of={nav.marks()}>
                  {(mark) => (
                    <View
                      role="button"
                      tooltip={<Hint label="Jump to change" />}
                      accessibilityLabel={"Jump to change " + (mark().index + 1)}
                      onPress={() => nav.go(mark().index)}
                      class="absolute"
                      style={{
                        top: mark().top,
                        width: 9,
                        height: mark().height,
                        backgroundColor: colors()[mark().tone],
                        opacity: nav.current() === mark().index ? 1 : 0.55,
                      }}
                    />
                  )}
                </Each>
              </View>
              <Floating />
            </View>
          </If>
        </If>
      </View>
    );
  }
  const canOpenExternal = () => {
    const change = file();
    return (
      !!change &&
      (change.source === "work" || change.source === "untracked") &&
      change.status !== "D" &&
      !change.submodule
    );
  };
  const previewMeta = () => {
    const view = mediaView();
    if (view) return view.meta();
    const result = preview();
    if (result.media?.length) return mediaDescription(result.media);
    if (result.info) return result.info;
    if (result.conflict) return "";
    if (!net() && !loadingNet() && w.errors().Diff) return w.errors().Diff;
    if (result.message) return t(result.message);
    if (result.binary?.length)
      return result.binary
        .map((side) => binaryMeta(side))
        .filter(Boolean)
        .join(" → ");
    return "";
  };
  let start = 0;
  function WindowActions() {
    return (
      <>
        <If when={!w.reading()}>
          <Button
            compact
            label={w.full() ? "Restore" : "Maximize"}
            icon={w.full() ? "Minimize2" : "Maximize2"}
            action={() => {
              transition();
              w.full.set(!w.full());
            }}
          />
        </If>
        <Button compact label="Close diff" icon="X" action={() => w.showFile(null)} />
      </>
    );
  }
  return (
    <>
      <If when={pending()}>
        <View class="flex-1 items-center justify-center">
          <Label text={t("Loading changes…")} tone="muted" />
        </View>
      </If>
      <If when={w.active()}>
        {(file) => (
          <View class="flex-1">
            <If when={!w.full() && !w.reading()}>
              <View
                accessibilityLabel="Resize history"
                class="hover:bg-black/5 dark:hover:bg-white/10"
                hitSlop={{ top: 3, bottom: 3 }}
                style={{ height: 1, cursor: "row-resize", justifyContent: "center" }}
                onTouchStart={(e) => {
                  ratio.begin();
                  start = top() - e.pageY;
                }}
                onTouchMove={(e) => ratio.move((start + e.pageY) / height())}
                onTouchEnd={() => ratio.save()}
              >
                <View style={{ height: 1, backgroundColor: colors().line }} />
              </View>
            </If>
            <If when={narrowToolbar()}>
              <View
                class="flex-row items-center pl-3 pr-1 gap-1"
                style={{ backgroundColor: colors().toolbar, minHeight: 28 }}
              >
                <View class="flex-row flex-1 min-w-0 items-center">
                  <CopyPath path={file().path} oldPath={file().oldPath} bold textWidth />
                </View>
                <WindowActions />
              </View>
            </If>
            <View
              class={
                narrowToolbar()
                  ? "flex-row flex-wrap items-center pl-3 pr-1 gap-1 py-1"
                  : "flex-row items-center pl-3 pr-1 gap-1 h-10"
              }
              style={{
                backgroundColor: colors().toolbar,
                borderBottomWidth: 1,
                borderColor: colors().line,
              }}
            >
              <If when={file()?.source !== "conflict" && !mergeHeader() && !covered()}>
                <FileNavigation
                  narrow={compactNav()}
                  history={showHistory() ? () => w.follow(file()) : undefined}
                  find={patch() ? () => searchOpen.set(!searchOpen()) : undefined}
                  files={w.fileNavigationOrder()}
                  current={file()}
                  samePath={w.tab() === "Changes" && w.lists().staging}
                  enabled={shortcutEnabled() && !w.writing()}
                  open={(f) => w.navigateFile(f)}
                  last={nav.current() === nav.stats().hunks - 1}
                />
              </If>
              <If when={patch() && nav.stats().hunks}>
                <View
                  testID="diff-line-stats"
                  class="flex-row items-center gap-1"
                  style={{ flexShrink: 0 }}
                >
                  <ChangeStats summary added={nav.stats().added} deleted={nav.stats().deleted} />
                </View>
              </If>
              <If
                when={
                  !net() &&
                  !w.otherDiff() &&
                  file().source !== "commit" &&
                  file().source !== "conflict" &&
                  !mergeHeader()
                }
              >
                <View
                  class="px-1.5 py-0.5 rounded-md"
                  style={{
                    flexShrink: 0,
                    backgroundColor: colors().canvas,
                    borderWidth: 1,
                    borderColor: colors().line,
                  }}
                >
                  <Label
                    text={t(file().source === "index" ? "Index" : "Local")}
                    size="small"
                    tone="accent"
                  />
                </View>
              </If>
              <If when={!narrowToolbar()}>
                <View
                  class="flex-row flex-1 min-w-0 items-center"
                  style={{ paddingLeft: file().source === "commit" ? 8 : 0 }}
                >
                  <CopyPath path={file().path} oldPath={file().oldPath} bold textWidth />
                </View>
              </If>
              <If when={snapshot()}>
                <DocumentModes
                  wide={width() >= 630}
                  mode={snapshotMode()}
                  change={snapshotMode.set}
                />
              </If>
              <If when={!!patch() && !rendered() && maySelectLines()}>
                <Button
                  compact
                  label="Select Changes…"
                  icon="SquareCheck"
                  disabled={!canSelectLines()}
                  action={() => {
                    const part = linePart();
                    if (part && canSelectLines()) {
                      w.lineSelection.set(part);
                      w.lines.set(true);
                    }
                  }}
                />
              </If>
              <If when={!!patch() && !rendered() && !compactNav()}>
                <Button
                  compact
                  label="Find in Changes"
                  icon="Search"
                  disabled={!patch()}
                  action={() => searchOpen.set(!searchOpen())}
                />
              </If>
              <If when={rendered() && canPreview()}>
                <PreviewButton selected toggle={() => rendered.set(false)} />
              </If>
              <If when={showHistory() && !compactNav()}>
                <Button
                  compact
                  icon="RotateCcwClock"
                  label="Show File History"
                  action={() => w.follow(file())}
                />
              </If>
              <If
                when={
                  !w.selectedStash() &&
                  (!file().range || !!file().range?.to) &&
                  file().source === "commit" &&
                  !file().submodule
                }
              >
                <MenuTrigger
                  icon="GitCompare"
                  accessibilityLabel="File versions"
                  items={versionItems(file())}
                  onSelect={(e) => w.inspectVersion(file(), e.id)}
                />
              </If>
              <If
                when={
                  !!w.headSha() &&
                  !file().submodule &&
                  (file().source === "work" || file().source === "index")
                }
              >
                <MenuTrigger
                  icon="GitCompare"
                  accessibilityLabel="Compare with"
                  items={localVersionActions.map((id) => ({
                    id,
                    label: id.split(" → ").map(t).join(" → "),
                  }))}
                  onSelect={(e) => w.compareLocal(file(), e.id)}
                />
              </If>
              {/* 全文超过预览上限时没有补丁，也要允许直接返回增量差异。 */}
              <If when={w.expandedDiff() && !patch() && !!preview().message && !rendered()}>
                <Button
                  compact
                  selected
                  label="Collapse Unchanged Lines"
                  icon="FoldVertical"
                  action={() => w.showFile(file())}
                />
              </If>
              <DiffToolbar
                narrow={narrowToolbar()}
                options={options()}
                save={save}
                nav={nav}
                showDiff={!!patch() && !rendered()}
                preview={
                  !rendered() && canPreview()
                    ? { selected: rendered(), toggle: () => rendered.set(!rendered()) }
                    : undefined
                }
                expanded={w.expandedDiff()}
                expand={() => w.showFile(file(), true)}
                collapse={() => w.showFile(file())}
              />
              <If when={mergeHeader()}>{(state) => <MergeHeaderTools state={state()} />}</If>
              <If when={conflictHeader()}>{(state) => <ConflictHeaderTools state={state()} />}</If>
              <If when={!narrowToolbar()}>
                <WindowActions />
              </If>
              <If when={narrowToolbar() && !rendered()}>
                <HeaderActions inline />
              </If>
            </View>
            <If when={!narrowToolbar() && !rendered()}>
              <HeaderActions />
            </If>
            <If when={searchOpen() && !!patch() && !covered()}>
              <View
                onFocusIn={() => w.diffFocused.set(true)}
                onFocusOut={() => w.diffFocused.set(false)}
              >
                <SearchBar />
              </View>
            </If>
            <If
              when={snapshot()}
              else={
                <If
                  when={rendered()}
                  else={<DiffPane error={!net() && !loadingNet() ? w.errors().Diff : undefined} />}
                >
                  <RenderedPreview
                    root={w.repo.root}
                    targets={sources()}
                    embedded
                    onView={(view) => mediaView.set(view)}
                  />
                </If>
              }
            >
              <View class="flex-row flex-1 min-h-0">
                <If when={snapshotMode() !== "Preview"}>
                  <DiffPane />
                </If>
                <If when={snapshotMode() === "Preview" || snapshotSplit()}>
                  <RenderedPreview
                    root={w.repo.root}
                    targets={sources()}
                    embedded
                    onView={(view) => mediaView.set(view)}
                  />
                </If>
              </View>
            </If>
            <If
              when={
                !preview().conflict && (!!previewMeta() || !!preview().media || !!preview().binary)
              }
            >
              <StatusBar testID="diff-status">
                <Label grow text={previewMeta()} size="meta" tone="muted" />
                <If when={mediaView()}>{(view) => <ImageViewBar view={view()} />}</If>
                <If when={canOpenExternal()}>
                  <ExternalStatusActions root={w.repo.root} path={file()?.path ?? ""} />
                </If>
                <If when={!canOpenExternal() && (preview().binary || preview().media)}>
                  <VersionActions
                    status
                    root={w.repo.root}
                    files={preview().binary ?? preview().media ?? []}
                  />
                </If>
              </StatusBar>
            </If>
          </View>
        )}
      </If>
      {/* 筛选弹层覆盖列表和差异，不卸载原生视图，保留滚动位置和导航状态。 */}
      <If when={w.filtering()}>
        <View class="absolute inset-0" onPress={() => w.filtering.set(false)} />
        <Filters w={w} width={width()} height={height()} close={() => w.filtering.set(false)} />
      </If>
    </>
  );
}
