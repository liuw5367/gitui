import { effect, signal, View } from "nsh";
import { Git } from "../../git/executor";
import { targetObject, type Target } from "../../git/media";
import { readPreview } from "../../git/previewLimit";
import { openDocument } from "../../git/editor";
import { Markdown } from "../files/Markdown";
import { Label } from "../Controls";
import { t } from "../../settings/i18n";

async function read(git: Git, source: Target) {
  const oid = await targetObject(git, source);
  if (!oid) return (await openDocument(git, source.path)).text;
  const data = await readPreview(git, ["cat-file", "blob", oid]);
  if (data.text === undefined) throw Error(data.message);
  return data.text;
}
function Page(p: { root: string; source: Target }) {
  const body = signal<string | null>(null),
    note = signal("Loading…");
  effect(() => {
    const git = new Git(p.root);
    let live = true;
    body.set(null);
    note.set("Loading…");
    void read(git, p.source)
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
    <View class="flex-1 min-w-0">
      <Label text={t(p.source.label)} size="meta" bold />
      <If when={body()} else={<Label text={t(note())} tone="muted" />}>
        {(value) => <Markdown root={p.root} source={p.source} text={value()} />}
      </If>
    </View>
  );
}
export function RenderedPreview(p: { root: string; targets: Target[] }) {
  return (
    <View testID="rendered-preview" class="flex-row flex-1 gap-2 px-2">
      <Each of={p.targets}>{(source) => <Page root={p.root} source={source()} />}</Each>
    </View>
  );
}
