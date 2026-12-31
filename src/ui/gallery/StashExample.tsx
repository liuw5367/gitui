import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { stashRowKey } from "../../git/stash";
import { DiffView } from "nsh/base";
import { patch } from "../diff/DiffGallery";
import { diffStyles } from "../diff/display";
export function StashExample() {
  const rows = signal([
      { oid: "af721021", title: "Theme changes" },
      { oid: "059afe30", title: "New theme file" },
    ]),
    index = signal(0),
    note = signal("");
  function remove(action: string) {
    note.set(action + " · " + rows()[index()].title);
    rows.update((old) => old.filter((_, i) => i !== index()));
    index.set(0);
  }
  return (
    <View class="gap-3">
      <Each of={rows()}>
        {(r, i) => (
          <Button
            label={"stash@{" + i() + "} · " + r().title}
            selected={index() === i()}
            action={() => {
              index.set(i());
              note.set("");
            }}
          />
        )}
      </Each>
      <If when={rows()[index()]} else={<Label text="No stashes" />}>
        {(r) => (
          <>
            <Label mono text={stashRowKey({ ...r(), index: index() })} />
            <View style={{ height: 200 }}>
              <DiffView
                class="flex-1"
                patch={
                  r().oid === "af721021"
                    ? patch
                    : "diff --git a/theme.ts b/theme.ts\nnew file mode 100644\n--- /dev/null\n+++ b/theme.ts\n@@ -0,0 +1 @@\n+export const theme = {};\n"
                }
                styles={diffStyles()}
              />
            </View>
            <View class="flex-row gap-2">
              <Button label="Apply" action={() => note.set("Applied · " + r().title)} />
              <Button label="Pop" action={() => remove("Popped")} />
              <Button
                label={note() === "Drop?" ? "Confirm drop" : "Drop"}
                action={() => (note() === "Drop?" ? remove("Dropped") : note.set("Drop?"))}
              />
            </View>
          </>
        )}
      </If>
      <Label text={note()} />
    </View>
  );
}
