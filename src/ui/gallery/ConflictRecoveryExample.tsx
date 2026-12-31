import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { Progress } from "nsh-ui";
import { Check } from "../Check";
export function ConflictRecoveryExample() {
  const files = ["src/theme.ts", "src/App.tsx"],
    done = signal<string[]>([]),
    state = signal("Rebase in progress");
  return (
    <View class="gap-3">
      <Label bold text={state()} />
      <Progress value={done().length * 50} />
      <Label text={done().length + " / 2 resolved"} />
      <If
        when={state() === "Rebase in progress"}
        else={
          <View class="flex-row gap-2">
            <If when={state() === "Abort rebase?"}>
              <Button label="Confirm abort" action={() => state.set("Aborted")} />
              <Button label="Cancel" action={() => state.set("Rebase in progress")} />
            </If>
            <Button
              label="Restart sample"
              action={() => {
                done.set([]);
                state.set("Rebase in progress");
              }}
            />
          </View>
        }
      >
        <Each of={files}>
          {(f) => (
            <Check
              label={f()}
              checked={done().includes(f())}
              action={() =>
                done.update((d) => (d.includes(f()) ? d.filter((v) => v !== f()) : [...d, f()]))
              }
            />
          )}
        </Each>
        <View class="flex-row gap-2">
          <Button
            label="Continue rebase"
            disabled={done().length !== files.length}
            action={() => state.set("Rebase complete")}
          />
          <Button label="Abort" action={() => state.set("Abort rebase?")} />
        </View>
      </If>
    </View>
  );
}
