import {
  Textarea,
  Switch,
  NumberInput,
  InputGroup,
  InputGroupAddon,
  Input,
  Field,
  FieldLabel,
  FieldError,
  Progress,
  FilterChip,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Alert,
  AlertDescription,
  Separator,
} from "nsh-ui";
import { TagMetadata } from "./TagMetadata";
import { FileManagementChoice } from "../settings/pages/Git";
import { ResetPaths } from "./ResetPaths";
import { colors } from "../design/theme";
import { StatusBadge } from "./StatusBadge";
import { signal, View } from "nsh";
import { Label } from "./Controls";
import { ShortcutCaps } from "./ShortcutCaps";

export function ComponentExamples() {
  const resets = signal(0);

  const tool = signal("/missing/git");
  const query = signal("");
  const points = signal<number | null>(7);
  const stash = signal(true);
  const staging = signal(false);
  const message = signal("Fix branch selection");
  const applied = signal(true);
  return (
    <View class="gap-3">
      <Label bold text="Tool paths" />
      <View class="flex-row items-center gap-2">
        <ResetPaths custom reset={() => resets.update((n) => n + 1)} />
        <Label text={"Resets · " + resets()} />
      </View>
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
      <View class="flex-row items-center gap-2">
        <Label grow text="Line spacing" />
        <NumberInput
          style={{ width: 180 }}
          size="sm"
          min={0}
          max={16}
          value={points()}
          accessibilityLabel="Example spacing"
          onChange={(e) => points.set(e.value)}
        />
      </View>
      <Switch size="sm" checked={stash()} onChange={(e) => stash.set(e.checked)}>
        Auto stash by default
      </Switch>
      <FileManagementChoice staging={staging()} change={(v) => staging.set(v)} />
      <Label bold text="Rewrite message" />
      <Textarea
        size="sm"
        accessibilityLabel="Example rewrite message"
        value={message()}
        onChange={(e) => message.set(e.value)}
        style={{ height: 92 }}
      />
      <Label text="Keyboard shortcuts" bold />
      <View class="flex-row items-center gap-3">
        <ShortcutCaps binding="mod+p" />
        <Separator orientation="vertical" class="h-4 self-center" />
        <ShortcutCaps binding="mod+shift+a" changed />
      </View>
      <Separator />
      <Label text="Repository status" bold />
      <View class="flex-row gap-1">
        <StatusBadge tone="modified" text="±12" />
        <StatusBadge tone="positive" text="↑3" />
        <StatusBadge tone="negative" text="↓2" />
      </View>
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
      <Label text="History filters" bold />
      <View class="flex-row gap-2">
        <FilterChip
          label="Branches"
          size="xs"
          valueText={applied() ? "2" : null}
          onClear={() => applied.set(false)}
          onPress={() => applied.set(!applied())}
        />
        <FilterChip label="Authors" size="xs" disabled />
      </View>
      <Label text="Conflict resolution" bold />
      <Progress
        accessibilityLabel="1 / 4 files resolved"
        value={25}
        trackStyle={{ height: 4, backgroundColor: colors().line }}
        indicatorStyle={{ backgroundColor: colors().positive }}
      />
      <Label bold text="Annotated tag" />
      <TagMetadata
        fields={["Alex <alex@example.com>", "2026-12-31 18:12 +0800", "Release candidate"]}
      />
    </View>
  );
}
