import { signal, View } from "nsh";
import { Label } from "../Controls";
import { FilterChip } from "nsh-ui";

export function HistoryFiltersExample() {
  const author = signal(false),
    branch = signal(false);
  const rows = [
    ["Alex", "main", "Release v1"],
    ["Lee", "main", "Fix keyboard focus"],
    ["Alex", "feat/ui", "Update theme"],
  ];
  return (
    <View class="gap-3">
      <View class="flex-row gap-2">
        <FilterChip
          label="Branches"
          valueText={branch() ? "main" : null}
          onClear={() => branch.set(false)}
          onPress={() => branch.set(!branch())}
        />
        <FilterChip
          label="Authors"
          valueText={author() ? "Alex" : null}
          onClear={() => author.set(false)}
          onPress={() => author.set(!author())}
        />
      </View>
      <Each
        of={rows.filter((r) => (!author() || r[0] === "Alex") && (!branch() || r[1] === "main"))}
      >
        {(r) => <Label text={r().join("  ·  ")} />}
      </Each>
    </View>
  );
}
