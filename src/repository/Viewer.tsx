import { ExternalFileActions } from "../ui/files/ExternalFileActions";
import { combinedPatch, matchingCombinedChanges } from "../ui/diff/combined";
import { matchingChanges } from "../ui/diff/search";
import { DiffToolbar } from "./DiffToolbar";
import { VersionView, localVersionActions, versionActions } from "./VersionView";
import { Filters } from "./Filters";
import { Hint } from "../ui/Controls";
import { shortcut } from "../settings/shortcuts";
import { saveCodeStyle } from "../settings/code";
import { t } from "../settings/i18n";
import { EditorOptions } from "./EditorOptions";
import { ConflictViewer } from "./ConflictViewer";
import { ImagePreview } from "../ui/diff/ImagePreview";
import { diffActions } from "./DiffActions";
import type { Preview as PreviewData } from "../git/media";
import { shortSha, type Change } from "../git/parse";
import { splitPreference } from "../ui/split";
import { Icon } from "../ui/Icon";
import { diffStyles } from "../ui/diff/display";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { ChangeStats } from "../ui/files/ChangeStats";
import { navigation } from "../ui/diff/navigation";
import { cleanup, computed, effect, untracked, signal, View } from "nsh";
import { DiffView, Editor, Input, MenuButton } from "nsh/base";
import { colors, transition } from "../design/theme";
import { Button, Label, searchStyle } from "../ui/Controls";
import { CopyPath } from "../ui/Copy";
import { Timeline } from "./Timeline";
import type { Workbench } from "./workbench";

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
        style={{ height: !p.w.active() && !pending() ? height() : p.w.full() ? 0 : top() }}
      >
        <Timeline w={p.w} />
      </View>
      <Each of={[p.w]}>
        {(item) => <Preview w={item()} width={width} height={height} ratio={ratio} top={top} />}
      </Each>
      <Each of={p.w.version() ? [p.w.version()!] : []}>
        {(item) => <VersionView w={p.w} request={item()} />}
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
  const parts = computed(() => {
    const file = w.active();
    const patch = w.preview().patch;
    const other = w.otherDiff();
    if (!file || !patch || !other?.preview.patch) return [];
    const pair = [
      { file, patch },
      { file: other.file, patch: other.preview.patch },
    ];
    return file.source === "index" ? pair : pair.reverse();
  });
  const mixed = () => parts().length > 0;
  const loadingPair = () =>
    !mixed() &&
    !!w.otherDiff() &&
    w.busy().some((task) => task === "Diff" || task === "Other Diff");
  const dual = () => !!w.otherDiff() && !mixed() && !loadingPair();
  const primaryPreview = computed(() => {
    const preview = w.preview();
    return mixed() ? { ...preview, patch: combinedPatch(parts()) } : preview;
  });
  const covered = () => w.editorPath() !== null || !!w.version();
  const shortcutEnabled = () => !covered() && !w.stashAction() && !w.filtering() && !w.lines();
  const focused = signal<Change["source"] | null>(null);
  const searchOpen = signal(false);
  const query = signal("");
  function restoreActions() {
    const file = w.active();
    if (!file) return;
    if (w.diffOptions().ignore) save({ ignore: false });
    else if (w.expandedDiff()) w.showFile(file);
  }
  const primary = previewPane(w.active, primaryPreview, "Diff", parts);
  const other = previewPane(
    () => w.otherDiff()?.file ?? null,
    () => w.otherDiff()?.preview,
    "Other Diff",
  );
  const current = () => (dual() && focused() === other.file()?.source ? other : primary);
  effect(() => {
    const file = w.active();
    focused.set(file?.source ?? null);
  });
  function previewPane(
    file: () => Change | null,
    data: () => PreviewData | undefined,
    errorKey: string,
    partsForPane?: typeof parts,
  ) {
    const empty: PreviewData = {};
    const preview = () => data() ?? empty;
    const patch = () => preview().patch;
    const active = () => current().file === file;
    const activate = () => {
      const source = file()?.source;
      if (dual() && source && !active()) {
        current().actions.clear();
        searchOpen.set(false);
        query.set("");
        focused.set(source);
      }
    };
    const actions = diffActions(
      w,
      file,
      patch,
      () => active() && shortcutEnabled(),
      restoreActions,
      partsForPane,
    );
    const fail = (message: string) =>
      w.errors.update((errors) => ({ ...errors, [errorKey]: message }));
    const nav = navigation(fail);
    effect(() => {
      if (covered() || loadingPair() || !patch()) {
        nav.reset();
        actions.reset();
      }
    });
    return { file, preview, patch, nav, actions, active, activate };
  }
  const results = computed(() => {
    const pane = current();
    return mixed()
      ? matchingCombinedChanges(parts(), query(), pane.actions.hunks())
      : matchingChanges(pane.patch() ?? "", query(), pane.actions.hunks());
  });
  function findChange(direction: number) {
    const ids = results();
    if (!ids.length) return;
    const nav = current().nav;
    const from = nav.current() ?? -1;
    const target =
      direction > 0
        ? (ids.find((id) => id > from) ?? ids[0])
        : (ids.findLast((id) => id < from) ?? ids.at(-1)!);
    nav.go(target);
  }
  const canJump = () => shortcutEnabled() && !loadingPair() && !!current().patch();
  shortcut("next", () => void current().nav.jump(true), { when: "notEditing" }, canJump);
  shortcut("previous", () => void current().nav.jump(false), { when: "notEditing" }, canJump);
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
    const pane = current();
    if (mixed())
      return pane.actions.selectedPart() ?? parts().find((part) => part.file === pane.file());
    const file = pane.file();
    const patch = pane.patch();
    return file && patch ? { file, patch } : undefined;
  }
  const maySelectLines = () => {
    const pane = current();
    const file = pane.actions.selectedPart()?.file ?? pane.file();
    return file?.status === "M" && (file.source === "index" || file.source === "work");
  };
  function canSelectLines() {
    return (
      !w.expandedDiff() &&
      maySelectLines() &&
      !!linePart() &&
      !loadingPair() &&
      !options().ignore &&
      !w.writing() &&
      !w.pending() &&
      !w.lines()
    );
  }
  const pending = () => w.holdDiff() && !w.active() && w.busy().includes("Details");
  const otherError = () => w.otherDiff()?.error || w.errors()["Other Diff"];
  const PrimaryHeaderActions = primary.actions.HeaderActions;
  function DiffPane(p: { pane: typeof primary; error?: string; title?: "Staged" | "Unstaged" }) {
    const { file, preview, patch, nav, actions, active, activate } = p.pane;
    const { Floating, HeaderActions } = actions;
    const renderKey = computed(() => ({
      file: file(),
      patch: patch(),
      geometry: options().size + ":" + options().mode,
    }));
    function reloadImage(zoom: number) {
      const selected = w.active();
      if (selected) w.showFile(selected, false, zoom);
    }
    const externalFallback = () => {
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
    };
    function sides() {
      const change = file();
      const revision = change?.revision ?? w.selected();
      if (change?.source === "commit" && revision) {
        const parent = revision.parents[0];
        return [parent ? shortSha(parent) : "Empty", shortSha(revision.sha)];
      }
      if (change?.source === "index") return [w.headSha() ? "HEAD" : "Empty", "Index"];
      if (change?.baseline) return [w.headSha() ? "HEAD" : "Empty", "Working Tree"];
      return [change?.source === "untracked" ? "Empty" : "Index", "Working Tree"];
    }
    return (
      <View class="flex-1 min-h-0" onFocusIn={activate}>
        <If when={p.title}>
          <View
            class="flex-row items-center gap-2 px-3"
            style={{
              height: 30,
              flexShrink: 0,
              backgroundColor: colors().toolbar,
              borderBottomWidth: 1,
              borderColor: colors().line,
            }}
          >
            <View
              role="button"
              class="justify-center h-full rounded hover:bg-black/5 dark:hover:bg-white/10"
              accessibilityLabel={p.title}
              accessibilityState={{ selected: active() }}
              onPress={activate}
            >
              <Label text={t(p.title!)} bold size="small" tone={active() ? "accent" : "ink"} />
            </View>
            <If when={patch() && nav.stats().hunks}>
              <ChangeStats summary added={nav.stats().added} deleted={nav.stats().deleted} />
            </If>
            <HeaderActions />
          </View>
        </If>
        <If when={preview().info}>
          {(info) => (
            <View class="px-3 py-1" style={{ backgroundColor: colors().sidebar }}>
              <Label text={info()} tone="muted" mono size="meta" />
            </View>
          )}
        </If>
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
          {(conflict) => <ConflictViewer w={w} conflict={conflict()} />}
        </If>
        <If when={preview().media}>
          {(files) => (
            <ImagePreview files={files()} initial={preview().zoom ?? -1} reload={reloadImage} />
          )}
        </If>
        <If when={preview().media && externalFallback() && !covered()}>
          <ExternalFileActions root={w.repo.root} path={file()?.path ?? ""} />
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
                <If when={externalFallback()}>
                  <ExternalFileActions root={w.repo.root} path={file()?.path ?? ""} />
                </If>
              </View>
            }
          >
            <If when={options().mode === "Split" && !mixed()}>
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
                {(layoutKey) => (
                  <DiffView
                    accessibilityLabel={p.title ? p.title + " code diff" : "Code diff"}
                    onMouseUp={activate}
                    selectLineOnPress
                    onLineSelectionChange={(e) => {
                      if (e.range) activate();
                      actions.line(e.range);
                    }}
                    onHunkBoundsChange={(e) => actions.bounds.set(e.hunkBounds)}
                    ref={(node) => {
                      actions.attach(node);
                      nav.attach(
                        node,
                        JSON.stringify([
                          mixed() ? "mixed" : file()?.source,
                          file()?.path,
                          file()?.revision?.sha ?? w.selected()?.sha,
                        ]),
                        layoutKey().geometry +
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
                    renderFileHeader={
                      mixed()
                        ? (section) => (
                            <View
                              class="flex-1 flex-row items-center gap-2 px-2"
                              style={{ backgroundColor: colors().sidebar }}
                            >
                              <Label
                                text={t(section.index === 0 ? "Staged" : "Unstaged")}
                                size="small"
                                tone="muted"
                                bold
                              />
                              <ChangeStats
                                summary
                                added={section.added}
                                deleted={section.deleted}
                              />
                            </View>
                          )
                        : undefined
                    }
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
                      onPress={() => {
                        activate();
                        nav.go(mark().index);
                      }}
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
  let start = 0;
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
            <If when={!w.full()}>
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
            <View
              class="flex-row items-center pl-3 pr-1 gap-1 h-10"
              style={{
                backgroundColor: colors().toolbar,
                borderBottomWidth: 1,
                borderColor: colors().line,
              }}
            >
              <If when={!dual() && primary.patch() && primary.nav.stats().hunks}>
                <View
                  testID="diff-line-stats"
                  class="flex-row items-center gap-1"
                  style={{ flexShrink: 0 }}
                >
                  <ChangeStats
                    summary
                    added={primary.nav.stats().added}
                    deleted={primary.nav.stats().deleted}
                  />
                </View>
              </If>
              <If when={!w.otherDiff() && file().source !== "commit"}>
                <View class="px-2" style={{ flexShrink: 0 }}>
                  <Label
                    text={t(file().source === "index" ? "Index" : "Local")}
                    size="small"
                    tone="accent"
                  />
                </View>
              </If>
              <View
                class="flex-row flex-1 min-w-0 items-center"
                style={{ paddingLeft: file().source === "commit" ? 8 : 0 }}
              >
                <CopyPath path={file().path} oldPath={file().oldPath} bold textWidth />
              </View>
              <If
                when={file().source !== "conflict" && !file().object && !current().preview().media}
              >
                <Button
                  compact
                  label="Find in changes"
                  icon="Search"
                  disabled={loadingPair() || !current().patch()}
                  action={() => searchOpen.set(!searchOpen())}
                />
              </If>
              <If when={!w.selectedStash() && file().source !== "untracked" && !file().submodule}>
                <Button
                  compact
                  icon="RotateCcwClock"
                  label="File history"
                  action={() => w.follow(file())}
                />
              </If>
              <If when={!w.selectedStash() && file().source === "commit" && !file().submodule}>
                <MenuButton
                  accessibilityLabel="File versions"
                  tooltip={<Hint label="File versions" />}
                  style={{ width: 26, height: 28 }}
                  class="items-center justify-center"
                  items={versionActions.map((id) => ({ id, label: t(id) }))}
                  onSelect={(e) => w.inspectVersion(file(), e.id)}
                >
                  <Icon name="GitBranch" color={colors().ink} />
                </MenuButton>
              </If>
              <If
                when={
                  !!w.headSha() &&
                  !file().submodule &&
                  (file().source === "work" || file().source === "index")
                }
              >
                <MenuButton
                  accessibilityLabel="Compare with"
                  tooltip={<Hint label="Compare with" />}
                  style={{ width: 26, height: 28 }}
                  class="items-center justify-center"
                  items={localVersionActions.map((id) => ({
                    id,
                    label: id.split(" → ").map(t).join(" → "),
                  }))}
                  onSelect={(e) => w.compareLocal(file(), e.id)}
                >
                  <Icon name="GitBranch" color={colors().ink} />
                </MenuButton>
              </If>
              <If
                when={file().source !== "conflict" && !file().object && !current().preview().media}
              >
                <DiffToolbar
                  options={options()}
                  save={save}
                  nav={current().nav}
                  expanded={w.expandedDiff()}
                  expand={() => w.showFile(file(), true)}
                  collapse={() => w.showFile(file())}
                  lines={
                    maySelectLines()
                      ? {
                          id: "lines",
                          label: t("Select changes…"),
                          disabled: !canSelectLines(),
                        }
                      : undefined
                  }
                  selectLines={() => {
                    const part = linePart();
                    if (part && canSelectLines()) {
                      w.lineSelection.set(part);
                      w.lines.set(true);
                    }
                  }}
                />
              </If>
              <If when={file().source === "conflict" || !!w.preview().text}>
                <EditorOptions w={w} />
              </If>
              <Button
                compact
                label={w.full() ? "Restore" : "Maximize"}
                icon={w.full() ? "Minimize2" : "Maximize2"}
                action={() => {
                  transition();
                  w.full.set(!w.full());
                }}
              />
              <Button compact label="Close diff" icon="X" action={() => w.showFile(null)} />
            </View>
            <If when={!dual() && !loadingPair()}>
              <PrimaryHeaderActions />
            </If>
            <If when={searchOpen() && !!current().patch() && !covered() && !loadingPair()}>
              <View
                class="flex-row items-center gap-1 px-3 py-1"
                style={{ backgroundColor: colors().toolbar }}
              >
                <Input
                  autoFocus
                  class="flex-1"
                  style={searchStyle()}
                  value={query()}
                  accessibilityLabel="Find in changes"
                  placeholder={t("Find in changes")}
                  onChange={(e) => query.set(e.value)}
                  onSubmit={() => findChange(1)}
                />
                <Label
                  text={String(results().length) + " · " + t("Matching change blocks")}
                  size="meta"
                  tone="muted"
                />
                <Button
                  compact
                  icon="ArrowUp"
                  label="Previous matching change"
                  disabled={!results().length}
                  action={() => findChange(-1)}
                />
                <Button
                  compact
                  icon="ArrowDown"
                  label="Next matching change"
                  disabled={!results().length}
                  action={() => findChange(1)}
                />
                <Button
                  compact
                  icon="X"
                  label="Close diff search"
                  action={() => {
                    searchOpen.set(false);
                    query.set("");
                  }}
                />
              </View>
            </If>
            <If when={loadingPair() && !covered()}>
              <View class="flex-1 items-center justify-center px-4">
                <Label text={t("Loading diff…")} tone="muted" />
              </View>
            </If>
            <If when={!loadingPair() && !dual()}>
              <DiffPane pane={primary} error={w.errors().Diff} />
            </If>
            <If when={dual()}>
              <Each of={[file().source === "index"]}>
                {(stagedFirst) => (
                  <>
                    <DiffPane
                      pane={stagedFirst() ? primary : other}
                      error={stagedFirst() ? w.errors().Diff : otherError()}
                      title="Staged"
                    />
                    <DiffPane
                      pane={stagedFirst() ? other : primary}
                      error={stagedFirst() ? otherError() : w.errors().Diff}
                      title="Unstaged"
                    />
                  </>
                )}
              </Each>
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
