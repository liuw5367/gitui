import { View } from "nsh";
import { shortcutLabel } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { colors } from "../design/theme";
import { Button, Label } from "../ui/Controls";
import { LayoutButton } from "../ui/diff/LayoutButton";
import { WrapButton } from "../ui/diff/WrapButton";
import type { Preferences } from "../ui/diff/preferences";
import type { navigation } from "../ui/diff/navigation";

export function DiffToolbar(p: {
  options: Preferences;
  save: (value: Partial<Preferences>) => void;
  nav: ReturnType<typeof navigation>;
  fixedPatch?: boolean;
  expanded?: boolean;
  expand?: () => void;
  collapse?: () => void;
  lines?: { disabled?: boolean };
  selectLines?: () => void;
}) {
  return (
    <>
      <If when={p.lines}>
        <Button
          compact
          label="Select Changes…"
          icon="SquareCheck"
          disabled={p.lines?.disabled}
          action={() => p.selectLines?.()}
        />
      </If>
      <If when={p.nav.stats().hunks}>
        <Button
          compact
          label="Previous Change"
          shortcut={shortcutLabel("previous")}
          icon="ArrowUp"
          action={() => void p.nav.jump(false)}
        />
        <View testID="diff-change-position">
          <Label
            text={
              (p.nav.current() === null ? "–" : String(p.nav.current()! + 1)) +
              " / " +
              p.nav.stats().hunks
            }
            size="small"
            mono
            tone="muted"
          />
        </View>
        <Button
          compact
          label="Next Change"
          shortcut={shortcutLabel("next")}
          icon="ArrowDown"
          action={() => void p.nav.jump(true)}
        />
      </If>
      <LayoutButton mode={p.options.mode} change={(mode) => p.save({ mode })} />
      <WrapButton wrap={p.options.wrap} toggle={() => p.save({ wrap: !p.options.wrap })} />
      <If when={!p.fixedPatch && p.expand}>
        <Button
          compact
          selected={p.expanded}
          label={p.expanded ? "Collapse Unchanged Lines" : "Show Full File"}
          icon={p.expanded ? "FoldVertical" : "UnfoldVertical"}
          action={() => (p.expanded ? p.collapse?.() : p.expand?.())}
        />
      </If>
    </>
  );
}
