import { mount, signal, Text, View } from "nsh";
import { SelectControl } from "../src/ui/Select";

mount(() => {
  const value = signal("feature/new");
  const branch = signal("main");
  return (
    <View class="gap-2">
      <SelectControl
        label="Target branch"
        value={value()}
        items={[{ value: "main", title: "main" }]}
        change={value.set}
      />
      <SelectControl
        label="Search branches"
        value={branch()}
        searchable
        searchPlaceholder="Find a branch"
        emptyText="No matching branches"
        items={[
          { value: "main", title: "main", group: "Local" },
          {
            value: "feature",
            title: "feature/long-branch-name",
            group: "Local",
            keywords: ["work"],
          },
          { value: "archive", title: "archive", group: "Remote", disabled: true },
        ]}
        change={branch.set}
      />
      <SelectControl
        label="Empty branches"
        value=""
        items={[]}
        placeholder="Choose a branch"
        searchable
        emptyText="No branches available"
        change={branch.set}
      />
      <SelectControl
        label="Disabled branches"
        value="main"
        items={[{ value: "main", title: "main" }]}
        disabled
        change={branch.set}
      />
      <Text>{"Selected branch · " + branch()}</Text>
    </View>
  );
});
