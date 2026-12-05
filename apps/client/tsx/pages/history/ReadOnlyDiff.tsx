import { signal, View } from "nsh";
import { DiffView, type DiffViewRef } from "nsh/base";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { AppText } from "../../ui/Text";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

export interface ReadOnlyDiffData {
  title: string;
  fileName: string | null;
  backLabel: string;
  externalLabel: string;
  previousFileLabel: string;
  nextFileLabel: string;
  previousChangeLabel: string;
  nextChangeLabel: string;
  copyLabel: string;
  blameLabel: string;
  splitLabel: string;
  unifiedLabel: string;
  switchToSplitLabel: string;
  switchToUnifiedLabel: string;
  foldLabel: string;
  unfoldLabel: string;
  wrapLabel: string;
  whitespaceLabel: string;
  ignoreWhitespaceLabel: string;
  positionLabel: string;
  noChangesLabel: string;
  noTextChangesLabel: string;
  feedback: string | null;
  patch: string;
  split: boolean;
  fold: boolean;
  wrap: boolean;
  whitespace: boolean;
  ignoreWhitespace: boolean;
  additions: number;
  deletions: number;
  hunks: number;
  fileIndex: number | null;
  fileCount: number;
  externalDiff: boolean;
  canBlame: boolean;
}

/** Shared TSX controls around NSH's native DiffView. */
export function ReadOnlyDiff(props: {
  data: ReadOnlyDiffData;
  onAction: (action: string, value?: string, enabled?: boolean) => void;
}) {
  const diffRef = signal<DiffViewRef | undefined>(undefined);
  const currentHunk = signal(0);
  const hunkCount = signal(props.data.hunks);
  const showWhitespace = (value: string) => value.split(/(?<=\n)/).map((line) => {
    const content = line.endsWith("\n") ? line.slice(0, -1) : line;
    const code = (content.startsWith("+") && !content.startsWith("+++"))
      || (content.startsWith("-") && !content.startsWith("---"))
      || content.startsWith(" ");
    if (!code) return line;
    const marked = `${content[0]}${content.slice(1).replaceAll(" ", "·").replaceAll("\t", "⇥")}`;
    return line.endsWith("\n") ? `${marked}\n` : marked;
  }).join("");
  const patch = props.data.whitespace ? showWhitespace(props.data.patch) : props.data.patch;
  const go = async (direction: "previous" | "next") => {
    const index = await diffRef()?.[direction === "previous" ? "previousHunk" : "nextHunk"]();
    if (index !== undefined && index !== null) currentHunk.set(index + 1);
  };

  return (
    <View testID="history-readonly-diff" class="absolute inset-0 z-10 flex-col" style={{ backgroundColor: color("content") }}>
      <View class="w-full shrink-0 flex-row items-center gap-2 border-b px-3" style={{ height: metrics.diffReturnHeight, backgroundColor: color("panel"), borderColor: color("line") }}>
        <AppButton small accessibilityLabel={props.data.backLabel} tooltip={props.data.backLabel} onPress={() => props.onAction("back")}>
          <AppIcon name="chev-left" size={13} tone="secondary" />
        </AppButton>
        <AppText class="min-w-0 flex-1" numberOfLines={1} textOverflow="ellipsis">{props.data.title}</AppText>
        {props.data.fileName ? <AppText size="secondary" class="max-w-80 min-w-0 font-mono" numberOfLines={1} textOverflow="ellipsis">{props.data.fileName}</AppText> : null}
        {props.data.fileIndex !== null ? <>
          <AppButton small tone="ghost" disabled={props.data.fileIndex <= 0} accessibilityLabel={props.data.previousFileLabel} tooltip={props.data.previousFileLabel} onPress={() => props.onAction("previous-file")}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
          <AppButton small tone="ghost" disabled={props.data.fileIndex + 1 >= props.data.fileCount} accessibilityLabel={props.data.nextFileLabel} tooltip={props.data.nextFileLabel} onPress={() => props.onAction("next-file")}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
          <AppText size="meta" tone="muted">{props.data.fileIndex + 1}/{props.data.fileCount}</AppText>
        </> : null}
        {props.data.externalDiff ? <AppButton small onPress={() => props.onAction("external")}><AppText size="secondary">{props.data.externalLabel}</AppText></AppButton> : null}
      </View>

      <View class="w-full shrink-0 flex-row items-center gap-1 border-b px-3 py-1" style={{ borderColor: color("line") }}>
        <AppIcon name="diff" size={13} tone="muted" />
        <AppText size="secondary" tone="success" class="font-mono">+{props.data.additions}</AppText>
        <AppText size="secondary" tone="danger" class="font-mono">−{props.data.deletions}</AppText>
        <View class="min-w-0 flex-1" />
        <AppButton small selected={props.data.split} accessibilityLabel={props.data.split ? props.data.switchToUnifiedLabel : props.data.switchToSplitLabel} onPress={() => props.onAction("layout", "", !props.data.split)}><AppText size="secondary">{props.data.split ? props.data.splitLabel : props.data.unifiedLabel}</AppText></AppButton>
        <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
        <AppButton small selected={!props.data.fold} accessibilityLabel={props.data.fold ? props.data.unfoldLabel : props.data.foldLabel} tooltip={props.data.fold ? props.data.unfoldLabel : props.data.foldLabel} onPress={() => props.onAction("option", "fold")}><AppIcon name="fold" size={12} tone="muted" /></AppButton>
        <AppButton small selected={props.data.wrap} accessibilityLabel={props.data.wrapLabel} tooltip={props.data.wrapLabel} onPress={() => props.onAction("option", "wrap")}><AppIcon name="wrap" size={12} tone="muted" /></AppButton>
        <AppButton small selected={props.data.whitespace} accessibilityLabel={props.data.whitespaceLabel} tooltip={props.data.whitespaceLabel} onPress={() => props.onAction("option", "whitespace")}><AppIcon name="space" size={12} tone="muted" /></AppButton>
        <AppButton small selected={props.data.ignoreWhitespace} accessibilityLabel={props.data.ignoreWhitespaceLabel} tooltip={props.data.ignoreWhitespaceLabel} onPress={() => props.onAction("option", "ignore-whitespace")}><AppIcon name="filter" size={12} tone="muted" /></AppButton>
        <View class="mx-1 h-4 w-px" style={{ backgroundColor: color("line") }} />
        <AppText size="meta" tone="muted" class="min-w-0">{props.data.hunks > 0
          ? props.data.positionLabel.replace("%{current}", String(currentHunk() || 1)).replace("%{total}", String(hunkCount() || props.data.hunks))
          : props.data.feedback ?? props.data.noTextChangesLabel}</AppText>
        <AppButton small tone="ghost" disabled={currentHunk() <= 1} accessibilityLabel={props.data.previousChangeLabel} tooltip={props.data.previousChangeLabel} onPress={() => void go("previous")}><AppIcon name="chev-left" size={12} tone="muted" /></AppButton>
        <AppButton small tone="ghost" disabled={currentHunk() >= (hunkCount() || props.data.hunks)} accessibilityLabel={props.data.nextChangeLabel} tooltip={props.data.nextChangeLabel} onPress={() => void go("next")}><AppIcon name="chev-right" size={12} tone="muted" /></AppButton>
        <AppButton small tone="ghost" disabled={!props.data.patch.trim()} accessibilityLabel={props.data.copyLabel} tooltip={props.data.copyLabel} onPress={() => props.onAction("copy-patch")}><AppIcon name="copy" size={12} tone="muted" /></AppButton>
        {props.data.canBlame ? <AppButton small tone="ghost" accessibilityLabel={props.data.blameLabel} tooltip={props.data.blameLabel} onPress={() => props.onAction("blame")}><AppIcon name="history" size={12} tone="muted" /></AppButton> : null}
      </View>

      {patch.trim().length === 0
        ? <View class="w-full min-h-0 flex-1 items-center justify-center"><AppText size="secondary" tone="muted">{props.data.feedback ?? props.data.noChangesLabel}</AppText></View>
        : <DiffView
          ref={(ref) => diffRef.set(ref)}
          class="w-full min-h-0 flex-1"
          patch={patch}
          language={props.data.fileName ?? ""}
          layout={props.data.split ? "split" : "unified"}
          ignoreWhitespace={props.data.ignoreWhitespace}
          softWrap={props.data.wrap}
          expandAll={!props.data.fold}
          fontSize={metrics.codeFont}
          lineHeight={metrics.codeLine}
          onStatsChange={(event) => {
            hunkCount.set(event.stats.hunks);
            currentHunk.set(event.stats.hunks === 0 ? 0 : Math.min(currentHunk() || 1, event.stats.hunks));
          }}
          onScroll={() => {
            void diffRef()?.currentHunk().then((index) => currentHunk.set(index == null ? 0 : index + 1));
          }}
        />}
    </View>
  );
}
