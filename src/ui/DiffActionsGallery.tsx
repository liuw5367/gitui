import { signal, View } from "nsh";
import { Button, Label } from "./Controls";
import { Check } from "./Check";
import { patchLines } from "./diff/PatchLines";
import { patch } from "./diff/DiffGallery";
import { selectedPatch, parsePatch } from "../git/partial";

export function DiffActionsGallery() {
  const { Lines, checked, ids } = patchLines(patch);
  const staging = signal(false),
    confirm = signal(false),
    status = signal("");
  const result = signal("");
  function run(label: string) {
    result.set(selectedPatch(parsePatch(patch), checked(), false));
    status.set(label + " · " + checked().size + " / " + ids.length);
    confirm.set(false);
  }
  return (
    <View class="gap-2">
      <Check
        label="Staging"
        checked={staging()}
        action={() => {
          staging.set(!staging());
          confirm.set(false);
        }}
      />
      <View style={{ height: 300 }}>
        <Lines onChange={() => confirm.set(false)} />
      </View>
      <View class="flex-row flex-wrap gap-2">
        <Each of={staging() ? ["Stage lines", "Unstage lines"] : ["Include", "Exclude"]}>
          {(label) => (
            <Button label={label()} disabled={!checked().size} action={() => run(label())} />
          )}
        </Each>
        <Button
          label={confirm() ? "Confirm discard" : "Discard lines"}
          tone="negative"
          disabled={!checked().size}
          action={() => (confirm() ? run("Discard lines") : confirm.set(true))}
        />
        <Button
          label="Reset"
          action={() => {
            checked.set(new Set());
            confirm.set(false);
            status.set("");
            result.set("");
          }}
        />
      </View>
      <Label text={status()} tone="accent" />
      <View selectable>
        <Label text={result()} wrap mono size="meta" />
      </View>
    </View>
  );
}
