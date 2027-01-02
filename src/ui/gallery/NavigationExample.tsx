import { signal, View } from "nsh";
import { Navigation } from "../../settings/Navigation";
import { WorkspaceNavigation } from "../../repository/Panel";
import { SearchModes } from "../../repository/SearchModes";
import { DocumentModes, type DocumentMode } from "../files/DocumentModes";
import { Button, Label, NavigationTabs } from "../Controls";
import { colors } from "../../design/theme";

export function NavigationExample() {
  const page = signal("General");
  const disabled = signal(false);
  const workspace = signal("Changes");
  const historyFilter = signal("Branches");
  const width = signal(360);
  const documentMode = signal<DocumentMode>("Code");
  const mode = signal<"Commands" | "Files" | "Text">("Commands");
  return (
    <View class="gap-4">
      <Label bold text="Workspace navigation" />
      <View
        testID="gallery-workspace-navigation"
        class="px-3 py-2"
        style={{ width: width(), backgroundColor: colors().sidebar }}
      >
        <WorkspaceNavigation
          width={width()}
          value={workspace()}
          change={workspace.set}
          badge={{ item: "Changes", text: "4", hint: "4 changed files", warning: false }}
        />
      </View>
      <View class="flex-row flex-wrap gap-2">
        <Button
          label={width() === 360 ? "Narrow sidebar" : "Widen sidebar"}
          action={() => width.set(width() === 360 ? 264 : 360)}
        />
        <Button
          label={width() === 200 ? "Show sidebar labels" : "Use icon sidebar"}
          action={() => width.set(width() === 200 ? 264 : 200)}
        />
      </View>
      <Label tone="muted" size="meta" text={"Sidebar width · " + width()} />
      <Label tone="muted" size="meta" text={"Workspace · " + workspace()} />
      <Label bold text="History filters" />
      <View testID="gallery-history-filter-navigation">
        <NavigationTabs
          label="Filter by"
          variant="default"
          options={["Branches", "Authors", "More"]}
          value={historyFilter()}
          change={historyFilter.set}
        />
      </View>
      <Label tone="muted" size="meta" text={"History filter · " + historyFilter()} />
      <Label bold text="Document toolbar" />
      <View class="flex-row items-center gap-2">
        <DocumentModes wide={width() === 360} mode={documentMode()} change={documentMode.set} />
        <Label size="meta" tone="muted" text={"Document · " + documentMode()} />
      </View>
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
