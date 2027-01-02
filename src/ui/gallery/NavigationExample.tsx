import { signal, View } from "nsh";
import { Navigation } from "../../settings/Navigation";
import { SearchModes } from "../../repository/SearchModes";
import { Button, Label } from "../Controls";
import { colors } from "../../design/theme";

export function NavigationExample() {
  const page = signal("General");
  const disabled = signal(false);
  const mode = signal<"Commands" | "Files" | "Text">("Commands");
  return (
    <View class="gap-4">
      <Label bold text="Search modes" />
      <SearchModes mode={mode()} change={mode.set} shortcuts={false} />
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
