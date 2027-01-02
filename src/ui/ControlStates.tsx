import { signal, View } from "nsh";
import { Switch } from "nsh-ui";
import { Check } from "./Check";
import { Button, Label } from "./Controls";
import { SelectControl } from "./Select";
import { MenuTrigger } from "./MenuTrigger";
import { colors } from "../design/theme";

export function ControlStates() {
  const note = signal("Ready");
  const branches = ["main", "develop", "release"].map((value) => ({ value, title: value }));
  return (
    <View class="gap-4">
      <Label
        text="Hover or press Tab to inspect focus. Click to change state."
        tone="muted"
        size="meta"
      />
      <View class="flex-row items-center gap-2">
        <Label text="Loading" size="meta" tone="muted" />
        <Button primary loading label="Scan" action={() => {}} />
        <Button loading label="Check for updates" action={() => {}} />
      </View>
      <Each of={["Default", "Selected", "Disabled"]}>
        {(state) => {
          const selected = signal(state() === "Selected");
          const disabled = state() === "Disabled";
          const branch = signal(selected() ? "develop" : "main");
          const toggle = () => selected.set(!selected());
          return (
            <View
              class="gap-3 p-3 rounded-lg"
              style={{ borderWidth: 1, borderColor: colors().line }}
            >
              <Label text={state()} bold />
              <View class="flex-row items-center flex-wrap gap-2">
                <Button
                  label="Fetch"
                  icon="RefreshCw"
                  selected={selected()}
                  disabled={disabled}
                  action={toggle}
                />
                <Button
                  compact
                  label={state() + " wrap"}
                  icon="WrapText"
                  selected={selected()}
                  disabled={disabled}
                  action={toggle}
                />
                <Check
                  label="Wrap"
                  name={state() + " checkbox"}
                  checked={selected()}
                  disabled={disabled}
                  action={toggle}
                />
                <Switch
                  size="sm"
                  accessibilityLabel={state() + " switch"}
                  checked={selected()}
                  disabled={disabled}
                  onChange={toggle}
                >
                  Switch
                </Switch>
                <MenuTrigger
                  accessibilityLabel={state() + " actions"}
                  text="Actions"
                  disabled={disabled}
                  items={[
                    { id: "fetch", label: "Fetch preview" },
                    { id: "pull", label: "Pull preview" },
                  ]}
                  onSelect={(e) => note.set("Preview · " + e.id)}
                />
              </View>
              <View class="flex-row flex-wrap gap-2">
                <Each of={[false, true]}>
                  {(search) => (
                    <SelectControl
                      label={state() + (search() ? " search" : " select")}
                      width={158}
                      value={branch()}
                      items={branches}
                      disabled={disabled}
                      searchable={search()}
                      searchPlaceholder="Search branches…"
                      change={branch.set}
                    />
                  )}
                </Each>
              </View>
            </View>
          );
        }}
      </Each>
      <Label text={note()} tone="muted" />
    </View>
  );
}
