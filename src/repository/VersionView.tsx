import { VersionActions } from "../ui/files/VersionActions";
import { RenderedPreview } from "../ui/diff/RenderedPreview";
import { svgPath } from "../ui/diff/SvgPreview";
import { markdownPath } from "../ui/files/Markdown";
import { comparePreview, type Preview, type Target } from "../git/media";
import { describePatch } from "../git/diff";
import type { Git } from "../git/executor";
import { ImagePreview } from "../ui/diff/ImagePreview";
import { resolveCommit } from "../git/history";
import { MenuTrigger } from "../ui/MenuTrigger";
import { DiffToolbar } from "./DiffToolbar";
import { saveCodeStyle } from "../settings/code";
import { defaults, type Preferences } from "../ui/diff/preferences";
import { navigation } from "../ui/diff/navigation";
import { shortcut } from "../settings/shortcuts";
import { Blame } from "./Blame";
import { planRestore, restoreVersion } from "../git/restoreVersion";
import { commitById, history } from "../git/history";
import { treeEntries } from "../git/snapshot";
import { cleanup, effect, untracked, signal, View } from "nsh";
import { DiffView, Input } from "nsh/base";
import { colors } from "../design/theme";
import { shortSha, type Change } from "../git/parse";
import { readPreview } from "../git/previewLimit";
import { t } from "../settings/i18n";
import { Button, Label, fieldStyle } from "../ui/Controls";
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
  const caption = signal(shortSha(revision.sha) + " → " + t("Working Tree"));
  const close = () => w.version.set(null);
  const visual = signal<Preview | null>(null);
  const sources = signal<NonNullable<Preview["sources"]>>([]);
  const rendered = signal(false);
  const canRender = () =>
    !!patch() &&
    sources().length > 0 &&
    sources().every((item) => markdownPath(item.path) || svgPath(item.path));
  let reloadImage: (zoom: number) => void;
  function display(result: Preview) {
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
  function resetResult() {
    w.cancel("Version");
    w.clearError("Version");
    visual.set(null);
    rendered.set(false);
    sources.set([]);
    patch.set("");
    caption.set("");
    compared = undefined;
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
  const target = signal("");
  const destination = signal<{ sha: string; path: string } | null>(null);
  let compared: { id: string; path: string } | undefined;
  const path = signal(file.path);
  const choose = mode === "Compare with Commit…";
  function compareCommit(revisionId = target().trim(), other = path(), zoom = -1) {
    reloadImage = (next) => compareCommit(revisionId, other, next);
    const id = revisionId,
      diffFlags = flags();
    destination.set(null);
    compared = { id, path: other };
    visual.set(null);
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
        caption.set(shortSha(revision.sha) + " → " + shortSha(to.sha) + " · " + other);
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
        await restoreVersion(git, plan);
        if (w.version() === p.request) close();
      },
      true,
    );
  }
  if (mode === "Annotate with Git Blame")
    return <Blame w={w} sha={revision.sha} path={file.path} close={close} />;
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
      target.set(previous.sha);
      path.set(previous.historicalPath);
      compareCommit();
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
          target.set(older.sha);
          path.set(older.historicalPath);
          compareCommit();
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
  else if (choose) resetResult();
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
  return (
    <View class="absolute inset-0" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center px-3 gap-2 h-10"
        style={{ backgroundColor: colors().toolbar }}
      >
        <Label text={t(mode)} bold />
        <CopyPath path={file.path} />
        <If when={canRender()}>
          <Button
            compact
            icon={rendered() ? "FileCode" : "Columns2"}
            label={rendered() ? "Source" : "Rendered preview"}
            selected={rendered()}
            action={() => rendered.set(!rendered())}
          />
        </If>
        <If when={patch() && !rendered()}>
          <DiffToolbar
            options={options()}
            save={save}
            nav={nav}
            expanded={expanded()}
            fixedPatch={mode === "Restore File…"}
            expand={mode === "Restore File…" ? undefined : () => expanded.set(true)}
            collapse={() => expanded.set(false)}
          />
        </If>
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
      <If when={choose}>
        <View class="flex-row items-center gap-2 px-3 py-1">
          <Input
            accessibilityLabel="Commit SHA"
            placeholder={t("SHA or ref")}
            style={{ ...fieldStyle(), width: 126 }}
            value={target()}
            onChange={(e) => {
              resetResult();
              target.set(e.value);
            }}
            onSubmit={() => compareCommit()}
          />
          <MenuTrigger
            icon="GitBranch"
            accessibilityLabel="Select revision"
            items={w.refs().map((r) => ({ id: r.full, label: r.full }))}
            onSelect={(e) => {
              resetResult();
              target.set(e.id);
              compareCommit(e.id);
            }}
          />
          <Input
            accessibilityLabel="Revision path"
            class="flex-1"
            style={fieldStyle()}
            value={path()}
            onChange={(e) => {
              resetResult();
              path.set(e.value);
            }}
            onSubmit={() => compareCommit()}
          />
          <Button label="Compare" action={() => compareCommit()} />
        </View>
      </If>
      <View class="flex-row items-center gap-1 px-3 py-2">
        <Label text={caption()} tone="accent" mono size="meta" grow />
        <If when={visual()}>
          {(item) => (
            <VersionActions root={w.repo.root} files={item().binary ?? item().media ?? []} />
          )}
        </If>
        <If when={destination()}>
          {(end) => (
            <Button
              compact
              tiny
              icon="GitCommitHorizontal"
              label="Reveal target in History"
              action={() => w.jump(end().sha, end().path)}
            />
          )}
        </If>
      </View>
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
                    t(
                      w.busy().includes("Version")
                        ? "Loading…"
                        : choose && !caption()
                          ? "Enter a commit SHA, branch or tag"
                          : "No differences",
                    )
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
          <RenderedPreview root={w.repo.root} targets={sources()} />
        </If>
      </If>
    </View>
  );
}
