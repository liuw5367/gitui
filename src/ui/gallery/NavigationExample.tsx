import { signal, View } from "nsh";
import { Navigation } from "../../settings/Navigation";
import { WorkspaceNavigation } from "../../repository/Panel";
import { SearchModes } from "../../repository/SearchModes";
import { Button, Label } from "../Controls";
import { colors } from "../../design/theme";

export function NavigationExample() {
  const page = signal("General");
  const disabled = signal(false);
  const workspace = signal("Changes");
  const narrow = signal(false);
  const mode = signal<"Commands" | "Files" | "Text">("Commands");
  return (
    <View class="gap-4">
      <Label bold text="Workspace navigation" />
      <View
        testID="gallery-workspace-navigation"
        class="px-3 py-2"
        style={{ width: narrow() ? 264 : 360, backgroundColor: colors().sidebar }}
      >
        <WorkspaceNavigation
          width={narrow() ? 264 : 360}
          value={workspace()}
          change={workspace.set}
          badge={{ item: "Changes", text: "4", hint: "4 changed files", warning: false }}
        />
      </View>
      <Button
        label={narrow() ? "Widen sidebar" : "Narrow sidebar"}
        action={() => narrow.set(!narrow())}
      />
      <Label tone="muted" size="meta" text={"Workspace · " + workspace()} />
      <Label bold text="Search modes" />
      <View testID="gallery-search-modes">
        <SearchModes mode={mode()} change={mode.set} shortcuts={false} />
      </View>
      <Label tone="muted" size="meta" text={"Mode · " + mode()} />
      <Label bold text="Settings navigation" />
      <View
        class="flex-row overflow-hidden"
        style={{ height: 420, borderWidth: 1, borderColor: colors().line }}
      >
        <Navigation page={page()} disabled={disabled()} change={page.set} />
        <View class="flex-1 p-3 gap-3">
          <Label text={"Page · " + page()} bold />
          <Button
            label={disabled() ? "Enable navigation" : "Disable navigation"}
            action={() => disabled.set(!disabled())}
          />
        </View>
      </View>
    </View>
  );
}
