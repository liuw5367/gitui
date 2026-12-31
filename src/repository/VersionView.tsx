import { VersionActions } from "../ui/files/VersionActions";
import { binaryMeta } from "../ui/files/editorStatus";
import { StatusBar, StatusIcon } from "../ui/files/StatusBar";
import { RenderedPreview } from "../ui/diff/RenderedPreview";
import { svgPath } from "../ui/diff/SvgPreview";
import { markdownPath } from "../ui/files/Markdown";
import { comparePreview, type Preview, type Target } from "../git/media";
import { describePatch } from "../git/diff";
import type { Git } from "../git/executor";
import {
  ImagePreview,
  ImageViewBar,
  mediaDescription,
  type ImageView,
} from "../ui/diff/ImagePreview";
import { resolveCommit } from "../git/history";
import { DiffToolbar } from "./DiffToolbar";
import { saveCodeStyle } from "../settings/code";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { navigation } from "../ui/diff/navigation";
import { shortcut } from "../settings/shortcuts";
import { Blame } from "./Blame";
import { commitState } from "../git/commitScope";
import { saveDocument } from "../git/editor";
import { planRestore, restoreVersion } from "../git/restoreVersion";
import { commitById, history } from "../git/history";
import { treeEntries } from "../git/snapshot";
import { cleanup, effect, untracked, signal, View } from "nsh";
import { DiffView } from "nsh/base";
import { colors } from "../design/theme";
import { shortSha, type Change } from "../git/parse";
import { readPreview } from "../git/previewLimit";
import { t } from "../settings/i18n";
import { Button, Label, Hint } from "../ui/Controls";
import { CopyPath } from "../ui/Copy";
import { diffStyles } from "../ui/diff/display";
import type { Workbench } from "./workbench";

const versionComparisons = [
  "Compare with Working Tree",
  "Compare with Commit…",
  "Compare with Previous Revision",
];
export function versionGroups(file: Change) {
  return {
    comparisons: versionComparisons,
    annotations: !file.binary && file.status !== "D" ? ["Annotate with Git Blame"] : [],
    restore: ["Restore File…"],
  };
}
export const localVersionActions = [
  "HEAD → Working Tree",
  "HEAD → Index",
  "Index → Working Tree",
] as const;
type Request = NonNullable<ReturnType<Workbench["version"]>>;
export function VersionView(p: { w: Workbench; request: Request }) {
  const w = p.w;
  const { file, revision, mode } = p.request;
  const options = w.diffOptions;
  const patch = signal("");
  const expanded = signal(false);
  function save(change: Partial<Preferences>) {
    if (change === defaults || change.context !== undefined) expanded.set(false);
    void saveCodeStyle({ ...options(), ...change }).catch((e) =>
      w.errors.update((old) => ({ ...old, Version: String(e) })),
    );
  }
  const nav = navigation((message) => w.errors.update((e) => ({ ...e, Version: message })));
  const narrow = signal(false);
  const caption = signal(shortSha(revision.sha) + " → " + t("Working Tree"));
  const close = () => w.version.set(null);
  const visual = signal<Preview | null>(null);
  const mediaView = signal<ImageView | null>(null);
  const sources = signal<NonNullable<Preview["sources"]>>([]);
  const rendered = signal(false);
  const canRender = () =>
    !!patch() &&
    sources().length > 0 &&
    sources().every((item) => markdownPath(item.path) || svgPath(item.path));
  let reloadImage: (zoom: number) => void;
  function display(result: Preview) {
    mediaView.set(null);
    sources.set(result.sources ?? []);
    if (result.media || result.binary) visual.set(result);
    patch.set(result.patch ?? "");
    if (result.message && !result.binary)
      w.errors.update((e) => ({
        ...e,
        Version: [t(result.message!), result.info].filter(Boolean).join(" · "),
      }));
  }
  function load(git: Git, sides: Target[], zoom: number, args: string[]) {
    return comparePreview(git, sides, zoom, async () => {
      const result = await readPreview(git, args);
      if (result.text && describePatch(result.text, "M").message === "Binary file")
        return { message: "Binary file" };
      return { patch: result.text, message: result.message };
    });
  }
  cleanup(() => {
    w.cancel("Version");
    w.clearError("Version");
  });
  const flags = () => [
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--no-renames",
    "-U" + (expanded() ? 2097152 : options().context),
    ...(options().ignore ? ["-w"] : []),
  ];
  function compare(args: string[], zoom = -1) {
    const diffFlags = flags();
    visual.set(null);
    mediaView.set(null);
    rendered.set(false);
    sources.set([]);
    patch.set("");
    reloadImage = (next) => compare(args, next);
    const left = local === "Index → Working Tree" ? ":" : revision.sha;
    const sides: Target[] = [
      {
        label: left === ":" ? "Index" : shortSha(left),
        ref: left,
        path: local ? (file.oldPath ?? file.path) : file.path,
      },
      local === "HEAD → Index"
        ? { label: "Index", ref: ":", path: file.path }
        : { label: "Working Tree", path: file.path },
    ];
    void w.read(
      "Version",
      (git) => load(git, sides, zoom, ["diff", ...diffFlags, ...args]),
      display,
    );
  }
  const local = localVersionActions.find((action) => action === mode);
  function compareLocal() {
    if (!local) return;
    caption.set(local.split(" → ").map(t).join(" → "));
    const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
    compare([
      ...(local === "HEAD → Index"
        ? ["--cached", revision.sha]
        : local === "HEAD → Working Tree"
          ? [revision.sha]
          : []),
      "--",
      ...paths,
    ]);
  }
  const destination = signal<{ sha: string; path: string } | null>(null);
  let compared: { id: string; path: string } | undefined;
  function compareCommit(revisionId: string, other = file.path, zoom = -1) {
    reloadImage = (next) => compareCommit(revisionId, other, next);
    const id = revisionId,
      diffFlags = flags();
    destination.set(null);
    compared = { id, path: other };
    visual.set(null);
    mediaView.set(null);
    rendered.set(false);
    sources.set([]);
    patch.set("");
    caption.set("");
    void w.read(
      "Version",
      async (git) => {
        const sha = await resolveCommit(git, id);
        const to = await commitById(git, sha);
        if (!to) throw Error(t("Unknown commit"));
        async function blob(commit: typeof revision, name: string) {
          if (!name) throw Error(t("File not found"));
          const entries = treeEntries(
            await git.run(["ls-tree", "-z", commit.sha, "--", name]),
            commit,
          );
          const item = entries.find((f) => f.path === name && !f.submodule && f.mode !== "040000");
          if (!item?.object) throw Error(t("File not found") + " · " + name);
          return item.object;
        }
        const from = await blob(revision, file.path),
          dest = await blob(to, other);
        return {
          to,
          result: await load(
            git,
            [
              { label: shortSha(revision.sha), path: file.path, ref: revision.sha, oid: from },
              { label: shortSha(to.sha), path: other, ref: to.sha, oid: dest },
            ],
            zoom,
            ["diff", ...diffFlags, from, dest, "--"],
          ),
        };
      },
      ({ to, result }) => {
        destination.set({ sha: to.sha, path: other });
        caption.set(
          shortSha(revision.sha) +
            " → " +
            (p.request.targetLabel ?? shortSha(to.sha)) +
            (other === file.path ? "" : " · " + other),
        );
        display(result);
      },
    );
  }
  const restore = signal<Awaited<ReturnType<typeof planRestore>> | null>(null);
  const confirm = signal(false);
  function apply() {
    const plan = restore();
    if (!plan || !plan.patch || !confirm() || w.version() !== p.request) return;
    void w.write(
      "Restore file",
      async (git) => {
        if (w.fileDrafts.has(file.path)) throw Error(t("Unsaved file draft"));
        const state = await commitState(git);
        await restoreVersion(git, plan);
        w.rememberUndo(state, [plan.disk.path], (g) =>
          saveDocument(g, { ...plan.disk, text: plan.text }, plan.disk.text),
        );
        if (w.version() === p.request) close();
      },
      true,
    );
  }
  if (mode === "Annotate with Git Blame")
    return (
      <Blame cursor={p.request.cursor} w={w} sha={revision.sha} path={file.path} close={close} />
    );
  if (mode === "Compare with Previous Revision") {
    const rows = w.history();
    const i = rows.findIndex((c) => c.sha === revision.sha);
    const previous = rows[i + 1];
    if (
      w.fileScope() &&
      i >= 0 &&
      rows[i].historicalPath === file.path &&
      previous?.historicalPath
    ) {
      compareCommit(previous.sha, previous.historicalPath);
    } else {
      caption.set(t("Show File History"));
      void w.read(
        "Version",
        (git) =>
          history(git, { file: { path: file.path, revision: revision.sha }, text: "" }, 0, 2),
        (page) => {
          const older = page.rows[1];
          if (!older?.historicalPath) {
            w.errors.update((e) => ({ ...e, Version: t("No earlier version") }));
            return;
          }
          compareCommit(older.sha, older.historicalPath);
        },
      );
    }
  } else if (mode === "Restore File…") {
    caption.set(t("Working Tree") + " → " + shortSha(revision.sha));
    void w.read(
      "Version",
      (git) => planRestore(git, revision, file.path),
      (plan) => {
        restore.set(plan);
        patch.set(plan.patch);
      },
    );
  } else if (local) compareLocal();
  else if (mode === "Compare with Commit…" && p.request.target)
    compareCommit(p.request.target, p.request.targetPath || file.path);
  else compare([revision.sha, "--", file.path]);
  let previous = JSON.stringify(flags());
  effect(() => {
    const current = JSON.stringify(flags());
    if (current === previous) return;
    previous = current;
    untracked(() => {
      if (local) compareLocal();
      else if (mode === "Compare with Working Tree") compare([revision.sha, "--", file.path]);
      else if (compared && !restore()) compareCommit(compared.id, compared.path);
    });
  });
  shortcut(
    "next",
    () => {
      if (w.version() === p.request) void nav.jump(true);
    },
    { when: "notEditing" },
  );
  shortcut(
    "previous",
    () => {
      if (w.version() === p.request) void nav.jump(false);
    },
    { when: "notEditing" },
  );
  const statusMeta = () => {
    const view = mediaView();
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
    return caption();
  };
  return (
    <View class="absolute inset-0" style={{ backgroundColor: colors().canvas }}>
      <View
        onLayout={(e) => narrow.set(e.bounds.size.width < 600)}
        class="flex-row items-center px-3 gap-2 h-10"
        style={{
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <View class="flex-1 min-w-0">
          <View class="flex-row items-center gap-2">
            <CopyPath path={file.path} basename bold textWidth />
            <Label
              size="meta"
              tone="muted"
              grow
              text={file.path.slice(0, file.path.lastIndexOf("/") + 1)}
            />
          </View>
          <View
            tooltip={
              <Hint
                literal
                label={[revision.sha, destination()?.sha].filter(Boolean).join(" → ")}
              />
            }
          >
            <Label size="meta" tone="muted" text={caption() || t(mode)} />
          </View>
        </View>
        <If when={destination()}>
          {(end) => (
            <StatusIcon
              icon="GitCommitHorizontal"
              label="Reveal target in History"
              onPress={() => w.jump(end().sha, end().path)}
            />
          )}
        </If>

        <DiffToolbar
          narrow={narrow()}
          options={options()}
          save={save}
          nav={nav}
          showDiff={!!patch() && !rendered()}
          preview={
            canRender()
              ? { selected: rendered(), toggle: () => rendered.set(!rendered()) }
              : undefined
          }
          expanded={expanded()}
          fixedPatch={mode === "Restore File…"}
          expand={mode === "Restore File…" ? undefined : () => expanded.set(true)}
          collapse={() => expanded.set(false)}
        />
        <Button label="Close versions" compact icon="X" action={close} />
      </View>
      <If when={restore()?.patch}>
        <View class="flex-row items-center px-3 gap-2">
          <Label
            text={t(
              w.fileDrafts.has(file.path)
                ? "Unsaved file draft"
                : "Overwrite local edits. Index unchanged.",
            )}
            grow
            tone="negative"
            size="meta"
          />
          <Button
            label={confirm() ? "Confirm overwrite" : "Restore file"}
            disabled={
              !!w.writing() ||
              !!w.pending() ||
              w.busy().includes("Changes") ||
              w.fileDrafts.has(file.path)
            }
            action={() => (confirm() ? apply() : confirm.set(true))}
          />
        </View>
      </If>
      <If
        when={patch()}
        else={
          <If
            when={visual()}
            else={
              <View class="flex-1 items-center justify-center">
                <Label
                  text={
                    w.errors().Version ||
                    t(w.busy().includes("Version") ? "Loading…" : "No differences")
                  }
                  tone={w.errors().Version ? "negative" : "muted"}
                />
              </View>
            }
          >
            {(item) => (
              <If
                when={item().media}
                else={
                  <View class="flex-1 items-center justify-center gap-2">
                    <Label text={t("Binary file")} />
                    <Label text={item().info ?? ""} tone="muted" />
                  </View>
                }
              >
                <ImagePreview
                  files={item().media!}
                  initial={item().zoom ?? -1}
                  reload={(zoom) => reloadImage(zoom)}
                  chrome={false}
                  onView={(view) => mediaView.set(view)}
                />
              </If>
            )}
          </If>
        }
      >
        <If
          when={rendered()}
          else={
            <Each of={[patch()]}>
              {(data) => (
                <DiffView
                  accessibilityLabel="Version diff"
                  class="flex-1"
                  patch={data()}
                  ref={(node) => nav.attach(node, caption())}
                  onScroll={(e) => nav.scroll(e.offset.y, e.size.height, e.contentSize.height)}
                  styles={diffStyles()}
                  language={file.path}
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
          }
        >
          <RenderedPreview
            root={w.repo.root}
            targets={sources()}
            embedded
            onView={(view) => mediaView.set(view)}
          />
        </If>
      </If>
      <If when={visual() || mediaView()}>
        <StatusBar testID="version-status">
          <Label grow text={statusMeta()} size="meta" tone="muted" />
          <If when={mediaView()}>{(view) => <ImageViewBar view={view()} />}</If>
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
  );
}
