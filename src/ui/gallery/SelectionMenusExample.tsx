import { signal, View } from "nsh";
import { Label } from "../Controls";
import { MenuTrigger } from "../MenuTrigger";
import { SelectControl } from "../Select";
import { buttonGroups } from "../menu";

export function SelectionMenusExample() {
  const branch = signal("main");
  const details = signal(true);
  const order = signal("recent");
  const action = signal("No command selected");
  return (
    <View class="gap-4">
      <Label bold text="Searchable selection" />
      <SelectControl
        label="Example branch"
        value={branch()}
        searchable
        searchPlaceholder="Search example branches"
        emptyText="No matching branches"
        items={[
          { value: "main", title: "main", group: "Local" },
          {
            value: "feature",
            title: "feature/long-branch-name",
            group: "Local",
            keywords: ["work"],
          },
          { value: "origin/main", title: "origin/main", group: "Remote" },
          { value: "archive", title: "archive", group: "Remote", disabled: true },
        ]}
        change={branch.set}
      />
      <Label text={"Selected branch · " + branch()} tone="muted" size="meta" />
      <View class="flex-row gap-3">
        <View class="flex-1 min-w-0">
          <SelectControl
            label="Empty example branches"
            value=""
            items={[]}
            placeholder="Choose a branch"
            searchable
            emptyText="No branches available"
            change={() => {}}
          />
        </View>
        <View class="flex-1 min-w-0">
          <SelectControl
            label="Disabled example branches"
            value="main"
            items={[{ value: "main", title: "main" }]}
            disabled
            change={() => {}}
          />
        </View>
      </View>
      <Label bold text="Grouped commands" />
      <View class="flex-row gap-2">
        <MenuTrigger
          accessibilityLabel="Example commands"
          text="Example commands"
          items={[
            ...buttonGroups(
              [{ id: "copy", label: "Copy branch" }],
              [
                { id: "details", label: "Show details", checked: details() },
                { id: "locked", label: "Unavailable command", disabled: true },
              ],
            ),
            {
              id: "order",
              label: "",
              inline: true,
              singleSelection: true,
              items: [
                { id: "recent", label: "Most recent", checked: order() === "recent" },
                { id: "name", label: "By name", checked: order() === "name" },
              ],
            },
          ]}
          onSelect={({ id }) => {
            if (id === "details") details.set(!details());
            else if (id === "recent" || id === "name") order.set(id);
            action.set(id);
          }}
        />
        <MenuTrigger
          accessibilityLabel="Disabled example menu"
          text="Disabled"
          disabled
          items={[]}
        />
      </View>
      <Label
        text={"Details · " + (details() ? "On" : "Off") + " · Order · " + order()}
        tone="muted"
        size="meta"
      />
      <Label text={"Last command · " + action()} tone="muted" size="meta" />
    </View>
  );
}
