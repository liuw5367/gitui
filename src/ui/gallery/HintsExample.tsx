import { keymap, View } from "nsh";
import { Button as UiButton, HoverCard, Popover } from "nsh-ui";
import { Button, Label } from "../Controls";
import { CommitSummary } from "../CommitSummary";
import { useCopy } from "../Copy";

export function HintsExample() {
  const copy = useCopy();
  const commit = {
    sha: "a83f0d21a83f0d21a83f0d21a83f0d21a83f0d21",
    title: "Improve keyboard navigation in repository history",
    author: "Alexandra Fernández",
    time: 1767225600,
    path: "src/repository/Timeline.tsx",
  };
  return (
    <View class="gap-3">
      <Label bold text="Toolbar hint" />
      <View class="flex-row items-center gap-2">
        <Button
          compact
          icon="Copy"
          label="Copy path"
          shortcut={keymap.label("mod+c")}
          action={() => void copy(commit.path)}
        />
        <Label text="Example path" tone="muted" />
      </View>
      <Label bold text="Commit preview" />
      <View class="flex-row gap-2">
        <HoverCard
          style={{ width: 340 }}
          trigger={<UiButton variant="outline">Hover commit</UiButton>}
        >
          <CommitSummary {...commit} />
        </HoverCard>
        <Popover
          style={{ width: 340 }}
          trigger={<UiButton variant="outline">Commit details</UiButton>}
        >
          <CommitSummary {...commit} />
        </Popover>
      </View>
    </View>
  );
}
