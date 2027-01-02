import { signal, View } from "nsh";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  NumberInput,
  Textarea,
} from "nsh-ui";
import { Button, Label } from "../Controls";

export function FormFieldsExample() {
  const name = signal("origin");
  const url = signal("https://example.com/project.git");
  const note = signal("");
  const search = signal("");
  const count = signal<number | null>(10);
  const attempted = signal(false);
  const invalid = () => attempted() && (!name().trim() || name().includes(" "));
  function reset() {
    name.set("origin");
    url.set("https://example.com/project.git");
    note.set("");
    search.set("");
    count.set(10);
    attempted.set(false);
  }
  return (
    <View class="gap-4">
      <Field invalid={invalid()}>
        <FieldLabel>Remote name</FieldLabel>
        <Input
          accessibilityLabel="Example remote name"
          value={name()}
          onChange={(e) => {
            name.set(e.value);
            attempted.set(false);
          }}
        />
        <If when={invalid()}>
          <FieldError>Enter a name without spaces.</FieldError>
        </If>
      </Field>
      <Field>
        <FieldLabel>Remote URL</FieldLabel>
        <Input
          accessibilityLabel="Example remote URL"
          value={url()}
          onChange={(e) => url.set(e.value)}
        />
        <FieldDescription>Enter a Git remote URL.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Search with an addon</FieldLabel>
        <InputGroup>
          <Input
            accessibilityLabel="Example search"
            placeholder="Search branches"
            value={search()}
            onChange={(e) => search.set(e.value)}
          />
          <InputGroupAddon align="inlineEnd">
            <Label size="meta" tone="muted" text={String(search().length)} />
          </InputGroupAddon>
        </InputGroup>
      </Field>
      <Field>
        <FieldLabel>History page size</FieldLabel>
        <NumberInput
          accessibilityLabel="Example page size"
          min={1}
          max={100}
          value={count()}
          onChange={(e) => count.set(e.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Notes</FieldLabel>
        <Textarea
          accessibilityLabel="Example notes"
          placeholder="Optional description"
          value={note()}
          onChange={(e) => note.set(e.value)}
          style={{ height: 80 }}
        />
      </Field>
      <Input accessibilityLabel="Disabled example" value="Read-only configuration" disabled />
      <View class="flex-row gap-2">
        <Button label="Validate" primary action={() => attempted.set(true)} />
        <Button label="Reset example" action={reset} />
      </View>
    </View>
  );
}
