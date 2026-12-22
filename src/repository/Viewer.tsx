import { ExternalFileActions } from "../ui/files/ExternalFileActions";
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
import { shortSha } from "../git/parse";
import { splitPreference } from "../ui/split";
import { Icon } from "../ui/Icon";
import { diffStyles } from "../ui/diff/display";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { ChangeStats } from "../ui/files/ChangeStats";
import { navigation } from "../ui/diff/navigation";
import { cleanup, computed, effect, untracked, signal, View } from "nsh";
import { DiffView, Editor, Input, MenuButton } from "nsh/base";
import { colors, transition } from "../design/theme";
import { Button, Label, searchStyle, Segments } from "../ui/Controls";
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
  const actions = diffActions(w, () => {
    const file = w.active();
    if (!file) return;
    if (w.diffOptions().ignore) save({ ignore: false });
    else if (w.expandedDiff()) w.showFile(file);
  });
  const Floating = actions.Floating;
  const HeaderActions = actions.HeaderActions;
  const nav = navigation((message) => w.errors.update((errors) => ({ ...errors, Diff: message })));
  const searchOpen = signal(false);
  const query = signal("");
  const results = computed(() =>
    matchingChanges(w.preview().patch ?? "", query(), actions.hunks()),
  );
  function findChange(direction: number) {
    const ids = results();
    if (!ids.length) return;
    const current = nav.current() ?? -1;
    const target =
      direction > 0
        ? (ids.find((id) => id > current) ?? ids[0])
        : (ids.findLast((id) => id < current) ?? ids.at(-1)!);
    nav.go(target);
  }
  // 编辑器与历史版本覆盖工作区时保留导航位置，不保留被遮挡的原生 Diff 控件。
  const externalFallback = () => {
    const file = w.active();
    if (
      !file ||
      file.status === "D" ||
      file.submodule ||
      (file.source !== "work" && file.source !== "untracked")
    )
      return false;
    const preview = w.preview();
    if (preview.media?.length) return preview.media.every((side) => !side.src);
    return [
      "Binary file",
      "Diff exceeds preview limit",
      "Too many lines to preview",
      "Line too long to preview",
      "Non-UTF-8 content · preview unavailable",
    ].includes(preview.message ?? "");
  };
  const covered = () => w.editorPath() !== null || !!w.version();
  effect(() => {
    if (covered() || !w.preview().patch) {
      nav.reset();
      actions.reset();
    }
  });
  const canJump = () =>
    !covered() && !w.stashAction() && !!w.preview().patch && !w.filtering() && !w.lines();
  function jump(forward: boolean) {
    if (canJump()) void nav.jump(forward);
  }
  shortcut("next", () => jump(true), { when: "notEditing" }, canJump);
  shortcut("previous", () => jump(false), { when: "notEditing" }, canJump);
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
  const pending = () => w.holdDiff() && !w.active() && w.busy().includes("Details");
  const otherSide = computed(() => {
    const file = w.active();
    if (!w.lists().staging || !file || file.object) return undefined;
    if (file.source !== "index" && file.source !== "work" && file.source !== "untracked")
      return undefined;
    return w
      .files()
      .find(
        (row) =>
          row.path === file.path &&
          (file.source === "index"
            ? row.source === "work" || row.source === "untracked"
            : row.source === "index"),
      );
  });
  function sides() {
    const file = w.active();
    const revision = file?.revision ?? w.selected();
    if (file?.source === "commit" && revision) {
      const parent = revision.parents[0];
      return [parent ? shortSha(parent) : "Empty", shortSha(revision.sha)];
    }
    if (file?.source === "index") return [w.headSha() ? "HEAD" : "Empty", "Index"];
    return [file?.source === "untracked" ? "Empty" : "Index", "Working Tree"];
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
              <If when={w.preview().patch && nav.stats().hunks}>
                <View
                  testID="diff-line-stats"
                  class="flex-row items-center gap-1"
                  style={{ flexShrink: 0 }}
                >
                  <ChangeStats summary added={nav.stats().added} deleted={nav.stats().deleted} />
                </View>
              </If>
              <If when={otherSide()}>
                {(other) => (
                  <View style={{ width: 128, flexShrink: 0 }}>
                    <Segments
                      label="Diff source"
                      options={["Staged", "Unstaged"]}
                      value={file().source === "index" ? "Staged" : "Unstaged"}
                      change={(side) => {
                        if (side === (other().source === "index" ? "Staged" : "Unstaged"))
                          w.showFile(other());
                      }}
                    />
                  </View>
                )}
              </If>
              <If when={!otherSide() && file().source !== "commit"}>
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
              <If when={file().source !== "conflict" && !file().object && !w.preview().media}>
                <Button
                  compact
                  label="Find in changes"
                  icon="Search"
                  disabled={!w.preview().patch}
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
              <If when={file().source !== "conflict" && !file().object && !w.preview().media}>
                <DiffToolbar
                  options={options()}
                  save={save}
                  nav={nav}
                  expanded={w.expandedDiff()}
                  expand={() => w.showFile(file(), true)}
                  collapse={() => w.showFile(file())}
                  lines={
                    (file().source === "index" || file().source === "work") && file().status === "M"
                      ? {
                          id: "lines",
                          label: t("Select changes…"),
                          disabled:
                            w.expandedDiff() ||
                            !w.preview().patch ||
                            options().ignore ||
                            !!w.writing() ||
                            !!w.pending(),
                        }
                      : undefined
                  }
                  selectLines={() => w.lines.set(true)}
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
            <HeaderActions />
            <If when={searchOpen() && !!w.preview().patch && !covered()}>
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
            <If when={w.preview().info}>
              {(info) => (
                <View class="px-3 py-1" style={{ backgroundColor: colors().sidebar }}>
                  <Label text={info()} tone="muted" mono size="meta" />
                </View>
              )}
            </If>
            <If when={w.preview().text}>
              {/* 字号变化后重建只读原生视图，让语法着色按新字体重新排版。 */}
              <Each of={[options().size]}>
                {(size) => (
                  <Editor
                    class="flex-1"
                    readOnly
                    language={file().path}
                    value={w.preview().text}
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
            <If when={w.preview().conflict}>
              {(conflict) => <ConflictViewer w={w} conflict={conflict()} />}
            </If>
            <If when={w.preview().media}>
              {(files) => (
                <ImagePreview
                  files={files()}
                  initial={w.preview().zoom ?? -1}
                  reload={(zoom) => w.showFile(file(), false, zoom)}
                />
              )}
            </If>
            <If when={w.preview().media && externalFallback() && !covered()}>
              <ExternalFileActions root={w.repo.root} path={file().path} />
            </If>
            <If
              when={!covered() && !w.preview().conflict && !w.preview().text && !w.preview().media}
            >
              <If
                when={w.preview().patch}
                else={
                  <View class="flex-1 items-center justify-center px-4">
                    <Label
                      text={w.errors().Diff || t(w.preview().message || "Loading diff…")}
                      tone={w.errors().Diff ? "negative" : "muted"}
                    />
                    <If when={externalFallback()}>
                      <ExternalFileActions root={w.repo.root} path={file().path} />
                    </If>
                  </View>
                }
              >
                <If when={options().mode === "Split"}>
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
                  <Each of={[options().size + ":" + options().mode]}>
                    {(layoutKey) => (
                      <DiffView
                        accessibilityLabel="Code diff"
                        selectLineOnPress
                        onLineSelectionChange={(e) => actions.line(e.range)}
                        onHunkBoundsChange={(e) => actions.bounds.set(e.hunkBounds)}
                        ref={(node) => {
                          actions.attach(node);
                          nav.attach(
                            node,
                            JSON.stringify([
                              file().source,
                              file().path,
                              file().revision?.sha ?? w.selected()?.sha,
                            ]),
                            layoutKey() +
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
                        patch={w.preview().patch}
                        styles={diffStyles()}
                        language={file().path}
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
