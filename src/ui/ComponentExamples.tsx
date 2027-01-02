import {
  InputGroup,
  InputGroupAddon,
  Input,
  Field,
  FieldLabel,
  FieldError,
  Progress,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Alert,
  AlertDescription,
} from "nsh-ui";
import { signal, View } from "nsh";
import { Label } from "./Controls";

export function ToolFields() {
  const tool = signal("/missing/git");
  const query = signal("");
  return (
    <View class="gap-3">
      <Field invalid={tool() === "/missing/git"}>
        <FieldLabel>Git path</FieldLabel>
        <Input
          size="sm"
          cleanable
          accessibilityLabel="Example Git path"
          value={tool()}
          onChange={(e) => tool.set(e.value)}
        />
        <If when={tool() === "/missing/git"}>
          <FieldError>Executable not found</FieldError>
        </If>
      </Field>
      <Label bold text="Preferences" />
      <InputGroup size="sm">
        <Input
          accessibilityLabel="Example shortcut search"
          value={query()}
          placeholder="Search shortcuts"
          onChange={(e) => query.set(e.value)}
        />
        <InputGroupAddon align="inlineEnd">
          <Label
            size="meta"
            text={
              ["Commit", "Push", "Pull"].filter((s) =>
                s.toLowerCase().includes(query().toLowerCase()),
              ).length + " / 3"
            }
          />
        </InputGroupAddon>
      </InputGroup>
    </View>
  );
}

export function StatusExamples() {
  return (
    <View class="gap-3">
      <Label text="Tool detection" bold />
      <Alert variant="destructive">
        <AlertDescription>
          <View selectable>
            <Label
              wrap
              tone="negative"
              size="meta"
              text="Git executable not found in the selected directory."
            />
          </View>
        </AlertDescription>
      </Alert>
      <Label text="Repository search" bold />
      <Empty class="py-3">
        <EmptyHeader>
          <EmptyTitle>No results</EmptyTitle>
        </EmptyHeader>
      </Empty>
      <Label text="Conflict resolution" bold />
      <Progress accessibilityLabel="1 / 4 files resolved" value={25} />
    </View>
  );
}
