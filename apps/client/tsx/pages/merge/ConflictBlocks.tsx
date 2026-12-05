import { View } from "nsh";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";

interface Block { line: number }

function marker(line: string, character: string) {
  const match = new RegExp(`^(\\${character}{7,})(?:\\s|$)`).exec(line);
  return match?.[1].length;
}

function findBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const result: Block[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const width = marker(lines[index], "<");
    if (!width) continue;
    let hasSeparator = false;
    let hasEnd = false;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      if (marker(lines[cursor], "<")) break;
      if (marker(lines[cursor], "=") === width && /^={7,}\s*$/.test(lines[cursor])) hasSeparator = true;
      if (marker(lines[cursor], ">") === width) {
        hasEnd = true;
        break;
      }
    }
    if (hasSeparator && hasEnd) result.push({ line: index });
  }
  return result;
}

/** Toolbar for navigating and resolving conflict marker blocks in the Result editor. */
export function ConflictBlocks(props: {
  text: string;
  labels: Record<string, string>;
  active: number;
  onActive: (index: number, line: number) => void;
  onApply: (index: number, side: "ours" | "theirs" | "both") => void;
}) {
  const blocks = findBlocks(props.text);
  const label = (key: string) => props.labels[key] ?? key;
  const active = Math.min(props.active, Math.max(blocks.length - 1, 0));
  if (blocks.length === 0) return <View />;
  const go = (index: number) => {
    const bounded = Math.max(0, Math.min(blocks.length - 1, index));
    props.onActive(bounded, blocks[bounded].line);
  };

  return (
    <View class="w-full shrink-0 flex-row items-center gap-1.5 border-b px-3" style={{ height: 38, borderColor: color("line") }}>
      <AppButton small tone="ghost" accessibilityLabel={label("conflicts.previousBlock")} tooltip={label("conflicts.previousBlock")} onPress={() => go(active - 1)}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
      <AppText size="meta" tone="muted">{active + 1} / {blocks.length}</AppText>
      <AppButton small tone="ghost" accessibilityLabel={label("conflicts.nextBlock")} tooltip={label("conflicts.nextBlock")} onPress={() => go(active + 1)}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
      <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
      <AppButton small onPress={() => props.onApply(active, "ours")}><AppText size="meta">{label("conflicts.acceptBlockOurs")}</AppText></AppButton>
      <AppButton small onPress={() => props.onApply(active, "theirs")}><AppText size="meta">{label("conflicts.acceptBlockTheirs")}</AppText></AppButton>
      <AppButton small onPress={() => props.onApply(active, "both")}><AppText size="meta">{label("conflicts.acceptBlockBoth")}</AppText></AppButton>
    </View>
  );
}
