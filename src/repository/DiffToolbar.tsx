import { MenuButton, type MenuButtonItem } from "nsh/base";
import { shortcutLabel } from "../settings/shortcuts";
import { t } from "../settings/i18n";
import { colors } from "../design/theme";
import { Button, Hint, Label } from "../ui/Controls";
import { LayoutButton } from "../ui/diff/LayoutButton";
import { Icon } from "../ui/Icon";
import { displayChange, displayMenu } from "../ui/diff/display";
import { defaults, type Preferences } from "../ui/diff/preferences";
import type { navigation } from "../ui/diff/navigation";

export function DiffToolbar(p: {
  options: Preferences;
  save: (value: Partial<Preferences>) => void;
  nav: ReturnType<typeof navigation>;
  fixedPatch?: boolean;
  expanded?: boolean;
  expand?: () => void;
  collapse?: () => void;
  lines?: MenuButtonItem;
  selectLines?: () => void;
}) {
  return (
    <>
      <If when={p.nav.stats().hunks}>
        <Button
          iconSize={12}
          compact
          label="Previous change"
          shortcut={shortcutLabel("previous")}
          icon="ArrowUp"
          action={() => void p.nav.jump(false)}
        />
        <Button
          iconSize={12}
          compact
          label="Next change"
          shortcut={shortcutLabel("next")}
          icon="ArrowDown"
          action={() => void p.nav.jump(true)}
        />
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
      </If>
      <LayoutButton mode={p.options.mode} change={(mode) => p.save({ mode })} />
      <MenuButton
        tooltip={<Hint label="Diff options" />}
        accessibilityLabel="Diff options"
        class="items-center justify-center"
        style={{ width: 24, height: 28 }}
        items={[
          ...(!p.fixedPatch
            ? [
                {
                  id: "context",
                  label: "",
                  inline: true,
                  items: [
                    ...(p.expand
                      ? [{ id: "expand", label: t("Full file"), checked: !!p.expanded }]
                      : []),
                    ...[3, 10, 30].map((n) => ({
                      id: String(n),
                      label: n + " " + t("context lines"),
                      checked: !p.expanded && p.options.context === n,
                    })),
                    { id: "ignore", label: t("Ignore whitespace"), checked: p.options.ignore },
                  ],
                },
              ]
            : []),
          ...(p.lines ? [p.lines] : []),
          { id: "display", label: "", inline: true, items: displayMenu(p.options) },
          { id: "reset", label: t("Reset Diff settings") },
        ]}
        onSelect={(e) => {
          if (e.id === "lines") return p.selectLines?.();
          if (e.id === "expand") return p.expanded ? p.collapse?.() : p.expand?.();
          if (e.id === "reset") return p.save(defaults);
          const change = displayChange(e.id, p.options);
          if (change) return p.save(change);
          if (e.id === "ignore") return p.save({ ignore: !p.options.ignore });
          const context = Number(e.id);
          if ([3, 10, 30].includes(context)) {
            if (p.expanded && p.options.context === context) p.collapse?.();
            else p.save({ context });
          }
        }}
      >
        <Icon
          name="SlidersHorizontal"
          size={12}
          color={
            p.expanded || p.options.ignore || p.options.context !== 3
              ? colors().accent
              : colors().ink
          }
        />
      </MenuButton>
    </>
  );
}
