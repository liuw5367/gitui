import { signal, View } from "nsh";
import { Button, Label } from "../Controls";
import { Sha } from "../Sha";
import { ChangeStats } from "../files/ChangeStats";
import { Selectable } from "../Copy";
export function CommitDetailsExample() {
  const row = signal(0);
  const commits = [
    ["c12a7190", "Merge branch feat/editor", 18, 4],
    ["a160c910", "Support multiline input", 10, 1],
    ["be8920ce", "Keep editor selection", 8, 3],
  ] as const;
  const selected = () => commits[row()];
  return (
    <View class="gap-3">
      <Selectable>
        <Label bold text={selected()[1]} />
        <Label text="Alex Chen · alex@example.com" tone="muted" />
      </Selectable>
      <Sha value={String(selected()[0]).padEnd(40, "a")} />
      <ChangeStats summary added={selected()[2]} deleted={selected()[3]} />
      <View class="flex-row gap-2">
        <If when={!row()} else={<Button label="Back to merge" action={() => row.set(0)} />}>
          <Button label="Parent 1" action={() => row.set(1)} />
          <Button label="Parent 2" action={() => row.set(2)} />
        </If>
      </View>
    </View>
  );
}
