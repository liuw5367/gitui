import { VersionActions } from "../ui/files/VersionActions";
import { binaryMeta } from "../ui/files/editorStatus";
import { StatusBar, StatusIcon } from "../ui/files/StatusBar";
import { cleanup } from "nsh";
import { sizes, imagePath, images, type Preview, type Target } from "../git/media";
import {
  ImagePreview,
  ImageViewBar,
  mediaDescription,
  type ImageView,
} from "../ui/diff/ImagePreview";
import { t } from "../settings/i18n";
import { MergeViewer } from "./MergeViewer";
import { DiffToolbar } from "./DiffToolbar";
import { effect, Scroll, signal, Text, View } from "nsh";
import { DiffView, Editor } from "nsh/base";
import { colors } from "../design/theme";
import { diffStyles } from "../ui/diff/display";
import { navigation } from "../ui/diff/navigation";
import { shortcut } from "../settings/shortcuts";
import type { Preferences } from "../ui/diff/preferences";
import { Button, Hint, Label } from "../ui/Controls";
import { SelectControl } from "../ui/Select";
import { CopyButton, Selectable } from "../ui/Copy";
import { hasConflictMarkers } from "../git/mergeBlocks";
import { sourceBranch } from "../git/conflictSources";
import { resolveFile, type Choice, type Conflict } from "../git/conflicts";
import type { Workbench } from "./workbench";

// 整文件取舍视图的 DiffView 工具栏与文件标题栏同排显示，状态由 ConflictViewer 提供。
export type ConflictHeader = {
  options: () => Preferences;
  save: (change: Partial<Preferences>) => void;
  nav: ReturnType<typeof navigation>;
  expanded: () => boolean;
  expand: () => void;
  collapse: () => void;
};
export const conflictHeader = signal<ConflictHeader | null>(null);

export function ConflictHeaderTools(p: { state: ConflictHeader }) {
  const s = p.state;
  return (
    <DiffToolbar
      options={s.options()}
      save={s.save}
      nav={s.nav}
      expanded={s.expanded()}
      expand={s.expand}
      collapse={s.collapse}
    />
  );
}

export function ConflictViewer(p: {
  w: Workbench;
  conflict: Conflict;
  save: (change: Partial<Preferences>) => void;
}) {
  const c = p.conflict;
  // 可解析冲突块的普通文本直接进入全文件三栏对比；其余冲突保留整文件左右取舍。
  return (
    <If when={c.merge} else={<WholeFileView w={p.w} conflict={c} save={p.save} />}>
      {(source) => <MergeViewer w={p.w} conflict={c} source={source()} />}
    </If>
  );
}

function WholeFileView(p: {
  w: Workbench;
  conflict: Conflict;
  save: (change: Partial<Preferences>) => void;
}) {
  const c = p.conflict,
    w = p.w;
  const prefs = w.diffOptions;
  const choice = signal<Choice | null>(null);
  const stale = signal(w.mergeDrafts.has(c.file.path));
  const rebase = c.operation?.kind === "Rebase";
  const manual =
    !c.operation || !c.incoming || [c.ours, c.theirs].some((v) => v && !v.mode.startsWith("100"));
  const readable =
    (!c.ours || c.ours.text !== undefined) && (!c.theirs || c.theirs.text !== undefined);
  const busy = () => !!w.writing() || w.busy().includes("Changes");
  const expanded = signal(true);
  const nav = navigation((message) => w.errors.update((errors) => ({ ...errors, Diff: message })));
  const working = c.workingText;
  const marked = working !== undefined && hasConflictMarkers(working);
  const mode = signal(
    working !== undefined && !marked && !w.compareConflict() ? "Working result" : "Compare sides",
  );
  const canNavigate = () => readable && mode() !== "Working result";
  shortcut("next", () => void nav.jump(true), { when: "notEditing" }, canNavigate);
  shortcut("previous", () => void nav.jump(false), { when: "notEditing" }, canNavigate);
  const headerState: ConflictHeader = {
    options: () => w.diffOptions(),
    save: p.save,
    nav,
    expanded: () => expanded(),
    expand: () => expanded.set(true),
    collapse: () => expanded.set(false),
  };
  // 只有可解析正文时提供完整 DiffView 工具栏，并在离开时让出标题栏位置。
  effect(() => {
    if (!canNavigate()) return;
    conflictHeader.set(headerState);
    return () => {
      if (conflictHeader() === headerState) conflictHeader.set(null);
    };
  });
  function accept() {
    const action = choice();
    if (!action || busy() || w.preview().conflict !== c) return;
    choice.set(null);
    if (w.mergeDrafts.has(c.file.path)) return;
    void w.resolveConflict(c.file.path, action, (git) => resolveFile(git, c, action));
  }
  function confirmLabel(action: Choice) {
    if (action === "Mark resolved") return "Confirm Mark resolved";
    return action === "Accept Yours" ? "Confirm accept left" : "Confirm accept right";
  }
  function title(ours: boolean) {
    return ours ? (rebase ? "Rebase base" : "Yours") : rebase ? "Replayed commit" : "Theirs";
  }
  function sha(ours: boolean) {
    return ours ? c.operation?.head : c.incoming;
  }
  function header(ours: boolean) {
    if (!ours && mode() !== "Compare sides")
      return <Label text={t("Working result")} grow bold size="meta" />;
    if (ours && mode() === "Right vs working") ours = false;
    const version = ours ? c.ours : c.theirs;
    const id = sha(ours);
    const branch = id ? sourceBranch(id, w.refs()) : undefined;
    return (
      <View
        class="flex-row flex-1 min-w-0 items-center gap-1 px-2"
        style={{ height: 32, backgroundColor: colors().sidebar }}
      >
        <Label
          text={
            t(title(ours)) + (branch ? " · " + branch : "") + (id ? " · " + id.slice(0, 8) : "")
          }
          bold
          size="meta"
          grow
        />
        <If when={!version}>
          <Label text="Deleted" size="meta" tone="muted" />
        </If>
        <If when={id}>
          {(value) => <CopyButton tiny label={"Copy SHA " + value()} text={value()} />}
        </If>
      </View>
    );
  }
  function headers() {
    return (
      <View class="flex-row" style={{ gap: 1, backgroundColor: colors().line }}>
        <Each of={[mode()]}>
          {() => (
            <>
              {header(true)}
              <If when={readable && prefs().mode !== "Split"}>
                <Label text="→" tone="muted" />
              </If>
              {header(false)}
            </>
          )}
        </Each>
      </View>
    );
  }
  function readableView() {
    const location = () =>
      JSON.stringify([mode(), c.file.path, c.ours?.oid ?? "", c.theirs?.oid ?? ""]);
    const geometry = () =>
      [prefs().size, prefs().mode, prefs().wrap, prefs().context, expanded()].join(":");
    const renderKey = () => JSON.stringify([location(), prefs().size, prefs().mode]);
    return (
      <View class="flex-1">
        {headers()}
        {/* 字号或布局变化后重建原生 DiffView，与普通差异视图保持一致。 */}
        <Each of={[renderKey()]}>
          {() => (
            <DiffView
              class="flex-1"
              accessibilityLabel="Conflict file diff"
              oldValue={(mode() === "Right vs working" ? c.theirs : c.ours)?.text ?? ""}
              newValue={mode() === "Compare sides" ? (c.theirs?.text ?? "") : (working ?? "")}
              language={c.file.path}
              ref={(node) => nav.attach(node, location(), geometry())}
              onScroll={(e) => nav.scroll(e.offset.y, e.size.height, e.contentSize.height)}
              layout={prefs().mode === "Split" ? "split" : "unified"}
              expandAll={expanded()}
              contextLines={prefs().context}
              indicators="classic"
              styles={diffStyles()}
              inline={prefs().inline}
              lineNumbers={prefs().numbers}
              highlighting={prefs().syntax}
              softWrap={prefs().wrap}
              fontFamily={prefs().family}
              fontSize={prefs().size}
              lineHeight={prefs().size + prefs().spacing}
            />
          )}
        </Each>
      </View>
    );
  }
  // 二进制、特殊文件或超限内容没有可 diff 的正文，保留摘要文本。
  function message(ours: boolean) {
    if (!ours && mode() !== "Compare sides")
      return <Label text={t("Working result")} grow bold size="meta" />;
    if (ours && mode() === "Right vs working") ours = false;
    const version = ours ? c.ours : c.theirs;
    return (
      <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
        <Scroll class="flex-1 p-2">
          <Selectable>
            <Text
              style={{
                fontFamily: prefs().family,
                fontSize: prefs().size,
                color: colors().ink,
              }}
            >
              {version ? (version.text ?? version.message) : "Deleted"}
            </Text>
          </Selectable>
        </Scroll>
      </View>
    );
  }
  const picture = signal<Preview | null>(null);
  const pictureView = signal<ImageView | null>(null);
  const baseOnly = signal(false);
  // 只使用冲突索引里的对象，不能用工作区或分支头替代任一阶段。
  function showPicture(base: boolean, zoom = -1) {
    const sides: Target[] = [];
    function include(version: Conflict["ours"], label: string) {
      if (version?.mode.startsWith("100"))
        sides.push({ label, path: c.file.path, oid: version.oid });
    }
    if (base) include(c.base, "Base");
    else {
      include(c.ours, title(true));
      include(c.theirs, title(false));
    }
    if (!sides.length) return;
    picture.set(null);
    pictureView.set(null);
    void w.read(
      "Conflict image",
      (git) => (imagePath(c.file.path) ? images(git, sides, zoom) : sizes(git, sides)),
      (result) => {
        baseOnly.set(base);
        picture.set(result ?? null);
      },
    );
  }
  if (!readable) {
    showPicture(false);
    cleanup(() => w.cancel("Conflict image"));
  }
  const pictureMeta = () => {
    const item = picture();
    if (!item) return "";
    if (item.media?.length) return mediaDescription(item.media);
    if (item.binary?.length)
      return (
        item.info ||
        item.binary
          .map((side) => binaryMeta(side))
          .filter(Boolean)
          .join(" → ")
      );
    return "";
  };
  function messageView() {
    return (
      <View class="flex-1">
        {headers()}
        <If
          when={picture()?.media ? picture() : null}
          else={
            <View class="flex-row flex-1" style={{ gap: 1, backgroundColor: colors().line }}>
              {message(true)}
              <View style={{ width: 1, backgroundColor: colors().line }} />
              {message(false)}
            </View>
          }
        >
          {(item) => (
            <ImagePreview
              files={item().media!}
              initial={item().zoom ?? -1}
              reload={(zoom) => showPicture(baseOnly(), zoom)}
              chrome={false}
              onView={(view) => pictureView.set(view)}
            />
          )}
        </If>
        <If when={picture()}>
          <StatusBar testID="conflict-status">
            <Label grow text={pictureMeta()} size="meta" tone="muted" />
            <If when={pictureView()}>{(view) => <ImageViewBar view={view()} />}</If>
            <If when={c.base?.mode.startsWith("100") && picture()}>
              <StatusIcon
                icon="GitCompare"
                label={baseOnly() ? "Compare sides" : "Base"}
                onPress={() => showPicture(!baseOnly())}
              />
            </If>
            <VersionActions
              status
              root={w.repo.root}
              files={picture()?.binary ?? picture()?.media ?? []}
            />
          </StatusBar>
        </If>
      </View>
    );
  }
  return (
    <View class="flex-1">
      <If when={working !== undefined && readable}>
        <View class="flex-row items-center px-2 h-8">
          <SelectControl
            label="Conflict comparison"
            compact
            width={158}
            disabled={!!choice() || busy()}
            value={mode()}
            items={["Working result", "Compare sides", "Left vs working", "Right vs working"].map(
              (value) => ({ value, title: t(value) }),
            )}
            change={mode.set}
          />
        </View>
      </If>
      <If
        when={mode() === "Working result" && readable}
        else={readable ? readableView() : messageView()}
      >
        <Editor
          class="flex-1"
          accessibilityLabel="Working copy"
          value={working ?? ""}
          readOnly
          language={c.file.path}
          fontSize={prefs().size}
          fontFamily={prefs().family}
          lineHeight={prefs().size + prefs().spacing}
          softWrap={prefs().wrap}
          lineNumbers={prefs().numbers}
          highlighting={prefs().syntax}
        />
      </If>
      <View
        class="px-3 py-1 gap-1"
        style={{
          backgroundColor: colors().toolbar,
          borderTopWidth: 1,
          borderColor: colors().line,
        }}
      >
        <If when={stale()}>
          <Label text={t("File changed. Previous draft cannot be applied.")} tone="negative" />
          <Button
            label="Discard old draft"
            action={() => {
              w.mergeDrafts.delete(c.file.path);
              w.draftVersion.update((n) => n + 1);
              stale.set(false);
            }}
          />
        </If>
        <If when={!stale()}>
          <If
            when={choice()}
            else={
              <View class="flex-row items-center gap-2">
                <Label
                  grow
                  size="small"
                  tone="muted"
                  text={t("Edited externally? Refresh before staging.")}
                />
                <If when={!manual}>
                  <Button
                    label={
                      !c.ours
                        ? "Keep Deleted"
                        : !c.theirs
                          ? "Keep file"
                          : readable
                            ? "Accept left file"
                            : rebase
                              ? "Accept Rebase Base"
                              : "Accept Current"
                    }
                    disabled={busy()}
                    action={() => choice.set("Accept Yours")}
                  />
                  <Button
                    label={
                      !c.theirs
                        ? "Keep Deleted"
                        : !c.ours
                          ? "Keep file"
                          : readable
                            ? "Accept right file"
                            : rebase
                              ? "Accept Replayed Commit"
                              : "Accept Incoming"
                    }
                    disabled={busy()}
                    action={() => choice.set("Accept Theirs")}
                  />
                </If>
                <View
                  tooltip={
                    marked ? (
                      <Hint label="Remove conflict markers and refresh before staging" />
                    ) : undefined
                  }
                >
                  <Button
                    secondary
                    label="Mark resolved"
                    disabled={busy() || marked}
                    action={() => {
                      if (working !== undefined) mode.set("Working result");
                      choice.set("Mark resolved");
                    }}
                  />
                </View>
              </View>
            }
          >
            {(action) => (
              <View class="gap-1">
                <Label
                  text={
                    action() === "Mark resolved"
                      ? "Stage working copy of " + c.file.path
                      : ((action() === "Accept Yours" ? c.ours : c.theirs)
                          ? "Overwrite local edits and stage "
                          : "Delete and stage removal of ") + c.file.path
                  }
                  tone="negative"
                />
                <View class="flex-row gap-2">
                  <Button label="Cancel" action={() => choice.set(null)} />
                  <Button
                    primary
                    label={confirmLabel(action())}
                    disabled={busy()}
                    action={accept}
                  />
                </View>
              </View>
            )}
          </If>
        </If>
      </View>
    </View>
  );
}
