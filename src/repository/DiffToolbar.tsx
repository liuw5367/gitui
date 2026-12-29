import { MenuTrigger } from "../ui/MenuTrigger";
import { t } from "../settings/i18n";
import { View } from "nsh";
import { shortcutLabel } from "../settings/shortcuts";
import { Button, Label } from "../ui/Controls";
import { LayoutButton } from "../ui/diff/LayoutButton";
import { WrapButton } from "../ui/diff/WrapButton";
import type { Preferences } from "../ui/diff/preferences";
import type { navigation } from "../ui/diff/navigation";

export function PreviewButton(p: { selected: boolean; toggle: () => void }) {
  return (
    <Button compact icon="Eye" label="Rendered preview" selected={p.selected} action={p.toggle} />
  );
}

export function DiffToolbar(p: {
  options: Preferences;
  save: (value: Partial<Preferences>) => void;
  nav: ReturnType<typeof navigation>;
  narrow?: boolean;
  fixedPatch?: boolean;
  expanded?: boolean;
  expand?: () => void;
  collapse?: () => void;
  showDiff?: boolean;
  preview?: { selected: boolean; toggle: () => void };
}) {
  const toggleWrap = () => p.save({ wrap: !p.options.wrap });
  const toggleFull = () => (p.expanded ? p.collapse?.() : p.expand?.());
  const fullLabel = () => (p.expanded ? "Collapse Unchanged Lines" : "Show Full File");
  return (
    <>
      <If when={p.showDiff !== false && p.nav.stats().hunks}>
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
      <If when={p.showDiff !== false}>
        <LayoutButton mode={p.options.mode} change={(mode) => p.save({ mode })} />
      </If>
      <If when={p.preview}>
        {(preview) => <PreviewButton selected={preview().selected} toggle={preview().toggle} />}
      </If>
      <If when={p.showDiff !== false && p.narrow}>
        <MenuTrigger
          icon="Ellipsis"
          accessibilityLabel="Diff options"
          items={[
            { id: "wrap", label: t(p.options.wrap ? "Soft Wrap on" : "Soft Wrap off") },
            ...(!p.fixedPatch && p.expand ? [{ id: "full", label: t(fullLabel()) }] : []),
          ]}
          onSelect={(e) => (e.id === "wrap" ? toggleWrap() : toggleFull())}
        />
      </If>
      <If when={p.showDiff !== false && !p.narrow}>
        <WrapButton wrap={p.options.wrap} toggle={toggleWrap} />
      </If>
      <If when={p.showDiff !== false && !p.narrow && !p.fixedPatch && p.expand}>
        <Button
          compact
          selected={p.expanded}
          label={fullLabel()}
          icon={p.expanded ? "FoldVertical" : "UnfoldVertical"}
          action={toggleFull}
        />
      </If>
    </>
  );
}
