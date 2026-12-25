import { View } from "nsh";
import { DiffView } from "nsh/base";
import { colors } from "../../design/theme";
import { t } from "../../settings/i18n";
import { Button, Hint, Label } from "../Controls";
import { CopyButton } from "../Copy";
import { diffStyles } from "./display";
import type { Preferences } from "./preferences";

// 有共同祖先时两栏各自展示相对祖先的增删。普通标记缺少祖先时只显示该侧原文。
export function MergeSide(p: {
  title: string;
  subject?: string;
  sha?: string;
  left: boolean;
  text: string;
  base?: string;
  path: string;
  prefs: Preferences;
  selected: boolean;
  ignored: boolean;
  disabled: boolean;
  take: () => void;
  ignore: () => void;
}) {
  const removed = () => p.base === undefined && p.left;
  return (
    <View class="flex-1" style={{ backgroundColor: colors().canvas }}>
      <View
        class="flex-row items-center px-2 gap-1"
        style={{ height: 32, backgroundColor: colors().sidebar }}
      >
        <View
          class="flex-1 flex-row items-center gap-1"
          tooltip={p.subject ? <Hint label={p.subject} /> : undefined}
        >
          <Label text={t(p.title)} bold size="meta" grow />
          <If when={p.sha}>
            {(sha) => <CopyButton tiny label={"Copy SHA " + sha()} text={sha()} />}
          </If>
        </View>
        <Button
          small
          label={p.left ? "Take Left" : "Take Right"}
          icon={p.selected ? "Check" : undefined}
          disabled={p.disabled}
          primary={p.selected}
          action={p.take}
        />
        <Button
          small
          label={p.left ? "Ignore left" : "Ignore right"}
          icon={p.ignored ? "X" : undefined}
          disabled={p.disabled}
          tone={p.ignored ? "negative" : undefined}
          action={p.ignore}
        />
      </View>
      <If when={p.text || p.base} else={<Label text={t("Empty")} size="meta" tone="muted" />}>
        <DiffView
          class="flex-1"
          accessibilityLabel={p.title}
          oldValue={p.base ?? (removed() ? p.text : "")}
          newValue={removed() ? "" : p.text}
          language={p.path}
          layout="unified"
          expandAll
          indicators="classic"
          styles={diffStyles()}
          inline={p.prefs.inline}
          fontFamily={p.prefs.family}
          fontSize={p.prefs.size}
          lineHeight={p.prefs.size + p.prefs.spacing}
          lineNumbers={p.prefs.numbers}
          softWrap={p.prefs.wrap}
          highlighting={p.prefs.syntax}
        />
      </If>
    </View>
  );
}
