import { signal, View, computed } from "nsh";
import { Button, Label } from "../Controls";
import { Input } from "nsh-ui";
import { StatusBadge } from "../StatusBadge";
import { badges, statusSummary } from "../../repository/repositoryStatus";
export function RepositoryPickerExample() {
  const query = signal(""),
    selected = signal(""),
    stars = signal(["atlas"]);
  const items = [
    ["atlas", "# branch.head main", "1 M. index.ts"],
    ["shell", "# branch.head feat/menu", "# branch.ab +2 -1"],
    ["docs", "# branch.head main", "u UU README.md"],
  ].map(([name, ...data]) => ({
    name,
    info: { ...statusSummary(data.join("\0")), operation: undefined },
  }));
  const rows = computed(() =>
    items
      .filter((r) => r.name.includes(query().toLowerCase()))
      .sort((a, b) => Number(stars().includes(b.name)) - Number(stars().includes(a.name))),
  );
  return (
    <View class="gap-3">
      <Input
        accessibilityLabel="Example repository"
        placeholder="Search repositories"
        value={query()}
        onChange={(e) => query.set(e.value)}
      />
      <Each of={rows()}>
        {(r) => (
          <View class="flex-row gap-2 items-center">
            <Button
              icon="Star"
              compact
              selected={stars().includes(r().name)}
              label={"Favorite " + r().name}
              action={() =>
                stars.update((s) =>
                  s.includes(r().name) ? s.filter((n) => n !== r().name) : [...s, r().name],
                )
              }
            />
            <Button
              label={r().name}
              selected={selected() === r().name}
              action={() => selected.set(r().name)}
            />
            <Label grow text={r().info.branch} />
            <Each of={badges(r().info)}>
              {(b) => <StatusBadge text={b().text} tone={b().tone} />}
            </Each>
          </View>
        )}
      </Each>
      <If when={!rows().length}>
        <Label text="No matching repositories" />
      </If>
    </View>
  );
}
