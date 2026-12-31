import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { Input } from "nsh-ui";

export function BranchPickerExample() {
  const branches = ["main", "feat/editor", "fix/scroll", "origin/feat/search"],
    query = signal(""),
    current = signal("main");
  const matches = () => branches.filter((b) => b.toLowerCase().includes(query().toLowerCase()));
  return (
    <View class="gap-3">
      <Label bold text={"HEAD · " + current()} />
      <Input
        accessibilityLabel="Example branch"
        placeholder="Find branch"
        value={query()}
        onChange={(e) => query.set(e.value)}
      />
      <Each of={matches()}>
        {(b) => (
          <View class="flex-row items-center gap-3">
            <Button
              icon="GitBranch"
              label={b()}
              disabled={b() === current()}
              action={() => current.set(b())}
            />
            <Label
              tone="muted"
              text={b().startsWith("origin/") ? "Remote" : b() === current() ? "Current" : "Local"}
            />
          </View>
        )}
      </Each>
      <If when={!matches().length}>
        <Label text={"Create matching branch · " + query()} />
      </If>
    </View>
  );
}
