import { signal, View } from "nsh";
import { Check } from "./Check";
import { CommitBar } from "./CommitBar";
import { CommitMessage } from "./CommitMessage";
import { Button, Label } from "./Controls";
import { ChangeStats } from "./files/ChangeStats";

export function CommitEditorGallery() {
  const value = signal("fix: preserve file selection\n\nKeep the current line visible.");
  const amend = signal(false),
    skip = signal(false),
    note = signal("");
  const state = signal("Ready");
  const count = () => Array.from(value().split("\n", 1)[0]).length;
  const clean = () => state() === "No files" || state() === "Ahead";
  const disabled = () => !value().trim() || state() === "Busy" || clean();
  return (
    <View class="gap-3">
      <View class="flex-row flex-wrap gap-1">
        <Each of={["Ready", "No files", "Ahead", "Warning", "Busy", "Failed"]}>
          {(name) => (
            <Button
              small
              label={name()}
              selected={state() === name()}
              action={() => {
                state.set(name());
                note.set("");
              }}
            />
          )}
        </Each>
      </View>
      <View class="gap-2" style={{ width: 330, maxWidth: "100%" }}>
        <View class="flex-row items-center gap-2">
          <Label text={clean() ? "0 included" : "2 included"} grow />
          <If when={!clean()}>
            <ChangeStats summary added={23} deleted={8} />
          </If>
        </View>
        <CommitMessage
          value={value()}
          edit={value.set}
          placeholder="Commit message"
          label="Example draft"
          height={96}
        />
        <View class="flex-row gap-2 items-center">
          <Check label="Amend" checked={amend()} action={() => amend.set(!amend())} />
          <Check label="Skip hooks" checked={skip()} action={() => skip.set(!skip())} />
          <Label text={count() + "/72"} tone={count() > 72 ? "modified" : "muted"} />
        </View>
        <If when={state() === "Warning"}>
          <Label tone="modified" text="Check configuration file · .env" />
        </If>
        <If when={state() === "Failed"}>
          <Label tone="negative" text="Pre-commit hook rejected the commit" />
        </If>
        <CommitBar
          options={{
            disabled: state() === "Busy",
            upstream: "origin/main",
            ahead: state() === "Ahead" ? 2 : 0,
            canForce: true,
            commitPush: (force) =>
              note.set(force ? "Commit and Force Push requested" : "Commit and Push requested"),
            push: (force) => note.set(force ? "Force push requested" : "Push requested"),
          }}
          amend={amend()}
          disabled={disabled()}
          loading={state() === "Busy"}
          submit={() => note.set(amend() ? "Amend requested" : "Commit requested")}
        />
        <View class="flex-row gap-1">
          <Button small label="Clear" action={() => value.set("")} />
          <Button small label="Template" action={() => value.set("feat: \n\nDetails\n")} />
        </View>
        <Label tone="muted" text={note()} />
      </View>
    </View>
  );
}
