import { svgPath, staticSvg } from "./SvgPreview";
import { ImagePreview, type ImageView } from "./ImagePreview";
import type { MediaSide } from "../../git/media";
import { Editor } from "nsh/base";
import { computed, effect, signal, View } from "nsh";
import { Git } from "../../git/executor";
import { imagePath, images, targetObject, type Target } from "../../git/media";
import { readPreview } from "../../git/previewLimit";
import { openDocument } from "../../git/editor";
import { Markdown, markdownPath } from "../files/Markdown";
import { Button, Label } from "../Controls";
import { colors } from "../../design/theme";
import { t } from "../../settings/i18n";

async function read(git: Git, source: Target) {
  const oid = await targetObject(git, source);
  if (!oid) return (await openDocument(git, source.path)).text;
  const data = await readPreview(git, ["cat-file", "blob", oid]);
  if (data.text === undefined) throw Error(data.message);
  return data.text;
}
function Page(p: { root: string; source: Target; divided: boolean }) {
  // 相对链接只替换点击的一侧，始终保留原来的树或索引，不把历史路径交给工作树。
  const trail = signal<string[]>([]);
  const source = computed(() =>
    trail().length ? { ...p.source, path: trail().at(-1)!, oid: undefined } : p.source,
  );
  const picture = signal<MediaSide[] | null>(null);
  const zoom = signal(-1);
  const body = signal<string | null>(null),
    note = signal("Loading…");
  effect(() => {
    const git = new Git(p.root);
    let live = true;
    body.set(null);
    note.set("Loading…");
    picture.set(null);
    const current = source();
    if (imagePath(current.path)) {
      void images(git, [current], zoom())
        .then((result) => {
          if (live && result?.media) picture.set(result.media);
          else if (live) note.set("Unavailable");
        })
        .catch(() => {
          if (live) note.set("Unavailable");
        });
      return () => {
        live = false;
        git.cancel();
      };
    }
    void read(git, current)
      .then((text) => {
        if (!live) return;
        if (text.length > 524288) note.set("Diff exceeds preview limit");
        else if (text.includes("\uFFFD")) note.set("Non-UTF-8 content · preview unavailable");
        else if (!text) note.set("Empty file");
        else body.set(text);
      })
      .catch((error) => {
        if (live) note.set(error.message);
      });
    return () => {
      live = false;
      git.cancel();
    };
  });
  return (
    <View
      class="flex-1 min-w-0"
      style={{ borderLeftWidth: p.divided ? 1 : 0, borderColor: colors().line }}
    >
      <View
        testID="rendered-source-header"
        class="flex-row items-center pl-3 pr-1 gap-1"
        style={{
          height: 26,
          backgroundColor: colors().toolbar,
          borderBottomWidth: 1,
          borderColor: colors().line,
        }}
      >
        <If when={trail().length}>
          <Button
            compact
            tiny
            icon="ArrowLeft"
            label="Back"
            action={() => {
              zoom.set(-1);
              trail.set(trail().slice(0, -1));
            }}
          />
        </If>
        <Label
          text={t(p.source.label) + (trail().length ? " · " + source().path : "")}
          size="meta"
          bold
          grow
        />
      </View>
      <View class="flex-1 px-2 pt-2">
        <If
          when={picture()}
          else={
            <If when={body()} else={<Label text={t(note())} tone="muted" />}>
              {(value) => (
                <If
                  when={markdownPath(source().path)}
                  else={<Editor class="flex-1" readOnly value={value()} language={source().path} />}
                >
                  <Markdown
                    root={p.root}
                    source={source()}
                    text={value()}
                    open={(path) => {
                      if (path !== source().path) trail.set([...trail().slice(-31), path]);
                    }}
                  />
                </If>
              )}
            </If>
          }
        >
          {(files) => <ImagePreview files={files()} initial={zoom()} reload={zoom.set} />}
        </If>
      </View>
    </View>
  );
}
function VectorComparison(p: {
  root: string;
  targets: Target[];
  embedded?: boolean;
  onView?: (view: ImageView | null) => void;
}) {
  const files = signal<MediaSide[]>([]);
  effect(() => {
    const git = new Git(p.root);
    const targets = p.targets;
    let active = true;
    void Promise.all(
      targets.map(async (source) => {
        try {
          return staticSvg(await read(git, source), source.label);
        } catch {
          return { label: source.label, message: "Unavailable" };
        }
      }),
    ).then((rows) => {
      if (active) files.set(rows);
    });
    return () => {
      active = false;
      git.cancel();
    };
  });
  return (
    <If when={files().length} else={<Label text={t("Loading…")} />}>
      <ImagePreview
        files={files()}
        initial={-1}
        reload={() => {}}
        chrome={!p.embedded}
        onView={p.onView}
      />
    </If>
  );
}
export function RenderedPreview(p: {
  root: string;
  targets: Target[];
  embedded?: boolean;
  onView?: (view: ImageView | null) => void;
}) {
  return (
    <View testID="rendered-preview" class="flex-row flex-1">
      <If
        when={p.targets.some((item) => svgPath(item.path))}
        else={
          <Each of={p.targets}>
            {(source, index) => <Page root={p.root} source={source()} divided={index() > 0} />}
          </Each>
        }
      >
        <VectorComparison
          root={p.root}
          targets={p.targets}
          embedded={p.embedded}
          onView={p.onView}
        />
      </If>
    </View>
  );
}
