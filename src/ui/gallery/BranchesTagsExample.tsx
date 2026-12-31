import { signal, View } from "nsh";
import { Label, Segments } from "../Controls";
import { RefBadges, groupBadges } from "../RefBadges";
import { TagMetadata } from "../TagMetadata";
export function BranchesTagsExample() {
  const kind = signal<"Local" | "Remotes" | "Tags">("Local");
  const names = {
    Local: ["main", "feat/editor"],
    Remotes: ["origin/main", "origin/feat/editor"],
    Tags: ["v1.0", "v1.1-rc"],
  };
  return (
    <View class="gap-3">
      <Segments
        label="Reference kind"
        options={Object.keys(names)}
        value={kind()}
        change={(v) => kind.set(v as ReturnType<typeof kind>)}
      />
      <Each of={names[kind()]}>
        {(name, i) => (
          <View class="flex-row gap-2 items-center">
            <RefBadges
              wide
              head={name() === "main"}
              items={
                groupBadges([
                  {
                    name: name(),
                    kind: kind(),
                    full: name(),
                    sha: "1a527a90",
                    current: name() === "main",
                    upstream: "",
                    tracking: "",
                    time: 0,
                  },
                ]).get("1a527a90") ?? []
              }
            />
            <Label grow text={i() ? "Add keyboard navigation" : "Release build"} />
          </View>
        )}
      </Each>
      <If when={kind() === "Tags"}>
        <TagMetadata fields={["Lee", "2026-12-30", "v1.1-rc · Release candidate"]} />
      </If>
    </View>
  );
}
