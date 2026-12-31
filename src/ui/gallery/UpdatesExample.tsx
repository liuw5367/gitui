import { signal, View } from "nsh";
import { Button, Label, Segments } from "../Controls";
import { frequencies, frequency, due } from "../../settings/schedule";
import { Spinner } from "../Spinner";
import { cleanup } from "nsh";
export function UpdatesExample() {
  const mode = signal(frequency("Weekly")),
    status = signal("Idle"),
    offline = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
  function check() {
    status.set("Checking");
    timer = setTimeout(() => status.set(offline() ? "Offline" : "Update available · 1.1.0"), 650);
  }
  return (
    <View class="gap-3">
      <Segments
        label="Check frequency"
        options={[...frequencies]}
        value={mode()}
        change={(v) => mode.set(frequency(v))}
      />
      <Label
        text={
          due(mode(), 1, 86400001) ? "Check at next launch" : "No automatic check after one day"
        }
      />
      <View class="flex-row gap-2 items-center">
        <Button
          label="Offline"
          selected={offline()}
          disabled={status() === "Checking"}
          action={() => offline.set(!offline())}
        />
        <Button
          label={status() === "Offline" ? "Retry" : "Check sample update"}
          disabled={status() === "Checking"}
          action={check}
        />
        <If when={status() === "Checking"}>
          <Spinner size={14} />
        </If>
      </View>
      <Label text={status()} tone={status() === "Offline" ? "negative" : "muted"} />
    </View>
  );
}
