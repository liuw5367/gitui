import { signal, View } from "nsh";
import { colors } from "../design/theme";
import type { Change } from "../git/parse";
import { FileTree } from "./files/FileTree";
import { rowIdentity, type Group } from "./files/tree";
import { Button, Label } from "./Controls";

const work: Change = { path: "App.tsx", status: "M", source: "work", added: 9, deleted: 2 };
const shared: Change = { path: "src/Settings.tsx", status: "M", source: "work" };
const removed: Change = { path: "src/Legacy.tsx", status: "D", source: "work", deleted: 31 };
const renamed: Change = {
  path: "docs/guide.md",
  oldPath: "docs/start.md",
  status: "R",
  source: "index",
};
const fresh: Change = { path: "notes/评审记录.md", status: "?", source: "untracked", added: 12 };
const scenes = ["Changelists", "Staging", "Conflicts", "Large list", "Clean"];
function groups(scene: string): Group[] {
  const untracked = { title: "Untracked Files", files: [fresh] };
  switch (scene) {
    case "Clean":
      return [];
    case "Large list":
      return [
        {
          title: "Changes",
          listId: "default",
          active: true,
          files: Array.from({ length: 320 }, (_, i) => ({
            ...work,
            path: "packages/editor/very-long-directory-name/components/NavigationItem" + i + ".tsx",
          })),
        },
      ];
    case "Conflicts":
      return [
        { title: "Conflicts", files: [{ ...work, status: "U", source: "conflict" }] },
        { title: "Resolved files", files: [renamed] },
        { title: "Other changes", files: [removed] },
      ];
    case "Staging":
      return [{ title: "Changes", files: [work, renamed, removed] }, untracked];
    default:
      return [
        {
          title: "Changes",
          listId: "default",
          active: true,
          files: [work, { ...shared, listSlice: "default" }, removed],
        },
        {
          title: "Review",
          listId: "review",
          custom: true,
          files: [{ ...shared, listSlice: "review" }],
        },
        { title: "Later", listId: "later", custom: true, files: [] },
        untracked,
      ];
  }
}
export function ChangesGallery() {
  const scene = signal(scenes[0]);
  return (
    <View class="gap-2">
      <View class="flex-row flex-wrap gap-1">
        <Each of={scenes}>
          {(name) => (
            <Button
              small
              label={name()}
              selected={scene() === name()}
              action={() => scene.set(name())}
            />
          )}
        </Each>
      </View>
      <Each of={[scene()]} key={(name) => name}>
        {(name) => <Example scene={name()} change={scene.set} />}
      </Each>
    </View>
  );
}
function Example(p: { scene: string; change: (scene: string) => void }) {
  const staging = p.scene === "Staging",
    conflicts = p.scene === "Conflicts";
  const data = groups(p.scene);
  const active = signal<Change | null>(null);
  const checked = signal(
    new Set(
      staging ? [rowIdentity(renamed)] : p.scene === "Changelists" ? [rowIdentity(work)] : [],
    ),
  );
  const mixed = signal(
    new Set(
      staging
        ? [rowIdentity(work)]
        : p.scene === "Changelists"
          ? [rowIdentity({ ...shared, listSlice: "default" })]
          : [],
    ),
  );
  return (
    <View class="gap-2">
      <View
        class="p-2 rounded-md"
        style={{ height: 440, width: 326, maxWidth: "100%", backgroundColor: colors().sidebar }}
      >
        <FileTree
          groups={data}
          gutter={12}
          current={active()}
          select={active.set}
          staging={staging}
          changeMode={{
            disabled: conflicts,
            toggle: () => p.change(staging ? "Changelists" : "Staging"),
          }}
          hidePlaceholder={p.scene === "Clean"}
          checked={checked()}
          mixed={mixed()}
          check={
            conflicts
              ? undefined
              : (next, touched) => {
                  checked.set(next);
                  const remaining = new Set(mixed());
                  for (const key of touched) remaining.delete(key);
                  mixed.set(remaining);
                }
          }
        />
      </View>
      <Label
        size="meta"
        tone="muted"
        wrap
        text={active()?.path ?? "Select a file to see its path"}
      />
    </View>
  );
}
