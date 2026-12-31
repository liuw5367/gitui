import { cleanup, Scroll, signal, View } from "nsh";
import type { Ref } from "../git/refs";
import { t } from "../settings/i18n";
import { Button, Label } from "../ui/Controls";
import { TagMetadata } from "../ui/TagMetadata";
import { Heading, shade, surface } from "../ui/Dialog";
import { Sha } from "../ui/Sha";

import type { Workbench } from "./workbench";

export function TagDetails(p: { w: Workbench; tag: Ref }) {
  const w = p.w,
    tag = p.tag;
  const annotated = tag.oid && tag.oid !== tag.sha;
  const details = signal<string[]>([]);
  const close = () => w.tagDetails.set(null);
  if (annotated) {
    // 精确核对标签对象，避免同名标签被重建后把新附注和旧提交混在一起。
    void w.read(
      "Tag details",
      async (git) => {
        const data = await git.run([
          "for-each-ref",
          "--format=%(objectname)%00%(taggername) %(taggeremail)%00%(taggerdate:iso8601)%00%(contents:subject)%0a%0a%(contents:body)",
          tag.full,
        ]);
        const [oid, ...fields] = data.trimEnd().split("\0");
        if (oid !== tag.oid) throw Error("Target moved. Refresh and retry.");
        return fields;
      },
      details.set,
    );
    cleanup(() => w.cancel("Tag details"));
  }
  return (
    <>
      <View class="absolute inset-0" style={shade()} onPress={close} />
      <View class="absolute self-center gap-3 shadow-lg" style={{ ...surface(), width: 440 }}>
        <Heading icon="Tag" text={tag.name} />
        <Label text={t(annotated ? "Annotated tag" : "Lightweight tag")} />
        <Sha value={tag.sha} />
        <If when={annotated}>
          <Scroll style={{ height: 170 }}>
            <TagMetadata fields={details()} />
            <Label text={w.errors()["Tag details"] || ""} tone="negative" />
          </Scroll>
        </If>
        <Button dialog label="Close" action={close} />
      </View>
    </>
  );
}
