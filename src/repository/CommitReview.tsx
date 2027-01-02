import { identity } from "../ui/files/tree";
import { patchLines } from "../ui/diff/PatchLines";
import { CommitMessage } from "../ui/CommitMessage";
import { PreviewRow } from "../ui/PreviewRow";
import { FileNavigation } from "./FileNavigation";
import { VersionActions } from "../ui/files/VersionActions";
import { RenderedPreview } from "../ui/diff/RenderedPreview";
import { svgPath } from "../ui/diff/SvgPreview";
import { markdownPath } from "../ui/files/Markdown";
import { comparePreview, targets, type Preview } from "../git/media";
import {
  ImagePreview,
  ImageViewBar,
  mediaDescription,
  type ImageView,
} from "../ui/diff/ImagePreview";
import { DiffToolbar } from "./DiffToolbar";
import { diffSearch } from "./DiffSearch";
import { navigation } from "../ui/diff/navigation";
import { shortcut, settingsOpen } from "../settings/shortcuts";
import { saveCodeStyle } from "../settings/code";
import { CopyPath } from "../ui/Copy";
import { cleanup, computed, signal, token, View, List } from "nsh";
import { DiffView, type DiffHunk } from "nsh/base";
import { Git } from "../git/executor";
import { commit } from "../git/write";
import { diff } from "../git/diff";
import type { Change } from "../git/parse";
import type { CommitScope } from "../git/commitScope";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { shade, surface, Heading } from "../ui/Dialog";
import { ChangeStats } from "../ui/files/ChangeStats";
import { binaryMeta, languageName } from "../ui/files/editorStatus";
import { StatusBar } from "../ui/files/StatusBar";
import { diffStyles } from "../ui/diff/display";
import { chinese, t } from "../settings/i18n";
import type { Workbench } from "./workbench";

export function CommitReview(p: {
  w: Workbench;
  amend: string;
  message: () => string;
  edit: (value: string) => void;
}) {
  const w = p.w;
  const result = signal<CommitScope | null>(null);
  const failure = signal("");
  const current = signal<Change | null>(null);
  const patch = signal("");
  const note = signal("");
  const options = w.diffOptions;
  const expanded = signal(false);
  const hunks = signal<DiffHunk[]>([]);
  const report = (message: string) => w.errors.update((old) => ({ ...old, Review: message }));
  const nav = navigation(report);
  const rendered = signal(false);
  const { searchOpen, SearchBar } = diffSearch(
    patch,
    hunks,
    nav,
    () => !settingsOpen() && !w.promptOpen() && !rendered(),
  );
  shortcut(
    "next",
    () => void nav.jump(true),
    { when: "notEditing" },
    () => !!patch(),
  );
  shortcut(
    "previous",
    () => void nav.jump(false),
    { when: "notEditing" },
    () => !!patch(),
  );
  let generation = 0;
  const close = () => w.review.set(null);
  const key = "Commit preview diff";
  // 准备临时索引需要写对象，但预览绝不运行 commit 或 hook。关窗时取消并由提交链路清理临时索引。
  const git = new Git(w.repo.root, undefined, true);
  let closed = false;
  cleanup(() => {
    closed = true;
    git.cancel();
    w.cancel(key);
  });
  const { state, independent } = w.planCommit(p.amend);
  const editing = signal<{ file: Change; preview: string; context: number } | null>(null);
  function target(file: Change) {
    if (!independent) return;
    const matches = w.files().filter((f) => f.path === file.path && f.source !== "conflict");
    if (matches.length === 1) return matches[0];
  }
  function toggle(file: Change, include: boolean) {
    const id = identity(file);
    if (include) w.checkFiles(new Set([...w.checked(), id]), [id]);
    else w.setPart(id);
    rebuild();
  }
  function pick(file: Change) {
    const context = w.parts().get(identity(file))?.context ?? options().context;
    void w.read(
      "Review lines",
      (g) => diff(g, file, null, context),
      (data) => {
        if (data.patch) editing.set({ file, preview: data.patch, context });
        else failure.set(t(data.message || "No differences"));
      },
    );
  }
  cleanup(() => w.cancel("Review lines"));
  const visual = signal<Preview | null>(null);
  const imageView = signal<ImageView | null>(null);
  const sources = signal<NonNullable<Preview["sources"]>>([]);

  const canRender = () =>
    !!patch() &&
    sources().length > 0 &&
    sources().every((item) => markdownPath(item.path) || svgPath(item.path));
  function show(scope: CommitScope, f: Change, full = false, zoom = -1) {
    visual.set(null);
    imageView.set(null);
    rendered.set(false);
    sources.set([]);
    generation++;
    nav.reset();
    hunks.set([]);
    expanded.set(full);
    current.set(f);
    patch.set("");
    note.set(t("Loading…"));
    const row = {
      ...f,
      range: {
        from: { sha: scope.base, label: scope.base.slice(0, 8) },
        to: { sha: scope.tree, label: "Commit Preview" },
      },
    };
    void w.read(
      key,
      (g) =>
        comparePreview(g, targets(row, null), zoom, () =>
          diff(g, row, null, full ? 2097152 : options().context),
        ),
      (data) => {
        imageView.set(null);
        sources.set(data.sources ?? []);
        if (data.media || data.binary) visual.set(data);
        patch.set(data.patch ?? "");
        note.set(data.message ? [t(data.message), data.info].filter(Boolean).join(" · ") : "");
      },
    );
  }
  rebuild();
  function rebuild() {
    if (!w.commitState() || state !== w.commitState()) {
      close();
      return;
    }
    const plan = w.planCommit(p.amend);
    const { parts } = plan;
    w.cancel(key);
    w.cancel("Review lines");
    generation++;
    result.set(null);
    current.set(null);
    patch.set("");
    visual.set(null);
    imageView.set(null);
    note.set("");
    failure.set("");
    nav.reset();
    if (!plan.files.length && !p.amend) {
      result.set({ files: [], excluded: w.files(), partial: new Map(), tree: "", base: "" });
      return;
    }
    void commit(git, plan)
      .then((scope) => {
        if (!scope || closed) return;
        if (w.commitState() !== state || (independent && w.parts() !== parts)) {
          close();
          return;
        }
        w.reviewed.set({ tree: scope.tree, state });
        result.set(scope);
        if (scope.files.length) show(scope, scope.files[0]);
      })
      .catch((e) => {
        if (!closed) failure.set(String(e));
      });
  }
  const rows = computed(() => {
    const scope = result();
    if (!scope) return [];
    return [
      ...scope.files.map((file) => ({ file, included: true })),
      ...scope.excluded.map((file) => ({ file, included: false })),
    ];
  });
  function editSelection(file: Change) {
    close();
    w.showInChanges(file.path);
  }
  const total = (k: "added" | "deleted") =>
    result()?.files.reduce((n, f) => n + (f[k] ?? 0), 0) ?? 0;
  const reviewMeta = () => {
    const view = imageView();
    if (view) return view.meta();
    const item = visual();
    if (item?.media?.length) return mediaDescription(item.media);
    if (item?.binary?.length)
      return (
        item.info ||
        item.binary
          .map((side) => binaryMeta(side))
          .filter(Boolean)
          .join(" → ")
      );
    if (note()) return note();
    return current() ? languageName(current()!.path) : "";
  };
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View
        class="absolute inset-0 p-4 gap-2 shadow-lg"
        style={{ ...surface("panel"), margin: 24 }}
      >
        <View class="flex-row items-center gap-2">
          <Heading icon="GitCompare" text={chinese() ? "提交预览" : "Commit Preview"} />
          <View class="flex-1" />
          <If when={result()}>
            {(data) => (
              <>
                <Label
                  text={
                    data().files.length +
                    (chinese() ? " 个文件" : data().files.length === 1 ? " file" : " files")
                  }
                  size="meta"
                />
                <ChangeStats summary added={total("added")} deleted={total("deleted")} />
              </>
            )}
          </If>
          <If when={current()}>
            <Button
              compact
              icon="Locate"
              label="Show in Changes"
              action={() => editSelection(current()!)}
            />
          </If>
          <Button compact icon="X" label="Close commit preview" action={close} />
        </View>
        <If
          when={result()}
          else={<Label text={failure() || t("Loading…")} tone={failure() ? "negative" : "muted"} />}
        >
          {(data) => (
            <>
              <Label
                tone="muted"
                size="meta"
                text={
                  chinese()
                    ? (state.head ? "相对当前 HEAD 的更改" : "首次提交") + " · 仅显示已纳入的更改"
                    : (state.head ? "Changes against HEAD" : "Initial commit") +
                      " · Only included edits appear in the diff"
                }
              />
              <View class="flex-row flex-1 gap-3">
                <View
                  style={{
                    width: "33%",
                    maxWidth: 360,
                    backgroundColor: colors().sidebar,
                    borderRadius: token("radius"),
                  }}
                  class="p-2"
                >
                  <If when={!!data().partial.size || !!data().excluded.length}>
                    <Label
                      size="small"
                      tone="muted"
                      text={[
                        data().partial.size
                          ? data().partial.size + (chinese() ? " 项部分纳入" : " partial")
                          : "",
                        data().excluded.length
                          ? data().excluded.length + (chinese() ? " 项排除" : " excluded")
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  </If>
                  <List
                    class="flex-1"
                    each={rows()}
                    estimatedItemSize={42}
                    keyExtractor={(r) => r.file.source + ":" + r.file.path}
                  >
                    {(row) => {
                      const file = () => row().file;
                      return (
                        <View class="flex-row items-center">
                          <View class="flex-1">
                            <PreviewRow
                              file={file()}
                              kind={data().partial.get(file().path)}
                              included={row().included}
                              current={current() === file()}
                              disabled={
                                !row().included && !w.files().some((f) => f.path === file().path)
                              }
                              open={() =>
                                row().included ? show(data(), file()) : editSelection(file())
                              }
                            />
                          </View>
                          <If when={target(file())}>
                            {(item) => (
                              <>
                                <If
                                  when={
                                    item().source === "work" &&
                                    item().status === "M" &&
                                    !item().submodule
                                  }
                                >
                                  <Button
                                    compact
                                    icon="List"
                                    label={"Select lines " + file().path}
                                    action={() => pick(item())}
                                  />
                                </If>
                                <Button
                                  compact
                                  icon={row().included ? "Minus" : "Plus"}
                                  label={
                                    (row().included ? "Remove from preview " : "Add to preview ") +
                                    file().path
                                  }
                                  action={() => toggle(item(), !row().included)}
                                />
                              </>
                            )}
                          </If>
                        </View>
                      );
                    }}
                  </List>
                </View>
                <View class="flex-1 gap-2">
                  <View class="flex-row items-center gap-1">
                    <FileNavigation
                      files={data().files}
                      current={current()}
                      enabled={!w.writing()}
                      open={(f) => show(data(), f)}
                      last={nav.current() === nav.stats().hunks - 1}
                    />
                    <If when={current()} else={<Label text={t("No differences")} />}>
                      {(file) => <CopyPath path={file().path} oldPath={file().oldPath} bold />}
                    </If>
                    <If when={patch() && !rendered()}>
                      <Button
                        compact
                        label="Find in Changes"
                        icon="Search"
                        selected={searchOpen()}
                        action={() => searchOpen.set(!searchOpen())}
                      />
                    </If>
                    <DiffToolbar
                      options={options()}
                      nav={nav}
                      showDiff={!!patch() && !rendered()}
                      preview={
                        canRender()
                          ? { selected: rendered(), toggle: () => rendered.set(!rendered()) }
                          : undefined
                      }
                      save={(change) =>
                        void saveCodeStyle({ ...options(), ...change }).catch((e) =>
                          report(String(e)),
                        )
                      }
                      expanded={expanded()}
                      expand={() => show(data(), current()!, true)}
                      collapse={() => show(data(), current()!)}
                    />
                    <If when={expanded() && !patch() && note() !== t("Loading…")}>
                      <Button
                        compact
                        label="Collapse Unchanged Lines"
                        icon="FoldVertical"
                        action={() => show(data(), current()!)}
                      />
                    </If>
                  </View>
                  <If when={searchOpen() && !!patch() && !rendered()}>
                    <SearchBar />
                  </If>
                  <If
                    when={patch()}
                    else={
                      <If
                        when={visual()?.media ? visual() : null}
                        else={<Label tone="muted" text={note()} />}
                      >
                        {(item) => (
                          <ImagePreview
                            files={item().media!}
                            initial={item().zoom ?? -1}
                            reload={(zoom) => show(data(), current()!, false, zoom)}
                            chrome={false}
                            onView={(view) => imageView.set(view)}
                          />
                        )}
                      </If>
                    }
                  >
                    {(text) => (
                      <If
                        when={rendered()}
                        else={
                          <DiffView
                            accessibilityLabel="Included diff"
                            class="flex-1"
                            ref={(node) => {
                              const token = generation;
                              nav.attach(
                                node,
                                current()!.path,
                                options().mode + ":" + options().wrap + ":" + expanded(),
                              );
                              void node
                                .hunks()
                                .then((value) => {
                                  if (!closed && token === generation) hunks.set(value);
                                })
                                .catch(() => {});
                            }}
                            onScroll={(e) =>
                              nav.scroll(e.offset.y, e.size.height, e.contentSize.height)
                            }
                            patch={text()}
                            styles={diffStyles()}
                            language={current()?.path}
                            inline={options().inline}
                            lineNumbers={options().numbers}
                            highlighting={options().syntax}
                            softWrap={options().wrap}
                            fontFamily={options().family}
                            fontSize={options().size}
                            lineHeight={options().size + options().spacing}
                            layout={options().mode === "Split" ? "split" : "unified"}
                          />
                        }
                      >
                        <RenderedPreview
                          root={w.repo.root}
                          targets={sources()}
                          embedded
                          onView={(view) => imageView.set(view)}
                        />
                      </If>
                    )}
                  </If>
                  <If when={current() && (visual() || imageView() || note())}>
                    <StatusBar testID="review-status">
                      <Label grow text={reviewMeta()} size="meta" tone="muted" />
                      <If when={imageView()}>{(view) => <ImageViewBar view={view()} />}</If>
                      <If when={visual()}>
                        {(item) => (
                          <VersionActions
                            status
                            root={w.repo.root}
                            files={item().binary ?? item().media ?? []}
                          />
                        )}
                      </If>
                    </StatusBar>
                  </If>
                </View>
              </View>
            </>
          )}
        </If>
        <If when={result() && failure()}>
          <Label tone="negative" text={failure()} />
        </If>
        <CommitMessage
          label="Preview message"
          placeholder={t("Commit message")}
          value={p.message()}
          edit={p.edit}
          height={54}
        />
        <If when={editing()}>
          {(entry) => {
            const { file, preview, context } = entry();
            const id = identity(file);
            const { Lines, ids, checked, error } = patchLines(preview);
            const prior = w.parts().get(id);
            if (prior?.preview === preview) checked.set(new Set(prior.ids));
            else if (!prior && w.checked().has(id)) checked.set(new Set(ids));
            function apply() {
              editing.set(null);
              if (!checked().size || checked().size === ids.length)
                return toggle(file, !!checked().size);
              w.setPart(id, { context, preview, ids: checked(), total: ids.length });
              rebuild();
            }
            return (
              <View class="absolute inset-0 p-4 gap-2" style={surface("panel")} onPress={() => {}}>
                <Label text={error || file.path} />
                <Lines wrap={options().wrap} />
                <View class="flex-row items-center justify-start gap-2">
                  <Button label={t("Cancel")} action={() => editing.set(null)} />
                  <Button
                    disabled={!!error || !ids.length}
                    label={chinese() ? "更新预览" : "Update preview"}
                    action={apply}
                  />
                </View>
              </View>
            );
          }}
        </If>
      </View>
    </>
  );
}
