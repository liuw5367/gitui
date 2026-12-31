import { signal, View } from "nsh";
import { Label, Segments } from "../Controls";
import { CommitPreview } from "../../repository/CommitPreview";
import { StatusBadge } from "../StatusBadge";
export function SyncPreviewExample() {
  const mode = signal("Push");
  const ahead = [
      { sha: "cafe4711", title: "Add quick file search" },
      { sha: "d82a7369", title: "Use search history" },
    ],
    behind = [{ sha: "a1004caf", title: "Fix keyboard focus" }];
  return (
    <View class="gap-3">
      <Segments
        label="Sync direction"
        options={["Push", "Pull", "Diverged"]}
        value={mode()}
        change={mode.set}
      />
      <Label bold text="main ↔ origin/main" />
      <If when={mode() !== "Pull"}>
        <View class="flex-row gap-2">
          <StatusBadge tone="positive" text="↑2" />
          <Label text="Outgoing" />
        </View>
        <CommitPreview rows={ahead} />
      </If>
      <If when={mode() !== "Push"}>
        <View class="flex-row gap-2">
          <StatusBadge tone="negative" text="↓1" />
          <Label text="Incoming" />
        </View>
        <CommitPreview rows={behind} />
      </If>
      <If when={mode() === "Diverged"}>
        <Label text="Integrate incoming changes before pushing." tone="modified" />
      </If>
    </View>
  );
}
