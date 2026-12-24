import { Hint, iconButtonClass, iconButtonStyle } from "../ui/Controls";
import { saveCodeStyle } from "../settings/code";
import { MenuButton } from "nsh/base";
import { Icon } from "../ui/Icon";
import { displayMenu, displayChange } from "../ui/diff/display";
import { colors } from "../design/theme";
import type { Workbench } from "./workbench";

export function EditorOptions(p: { w: Workbench }) {
  const w = p.w;
  function update(id: string) {
    const change = displayChange(id, w.diffOptions());
    if (!change) return;
    void saveCodeStyle({ ...w.diffOptions(), ...change }).catch(() =>
      w.errors.update((e) => ({ ...e, DiffSettings: "Could not save editor settings" })),
    );
  }
  return (
    <MenuButton
      tooltip={<Hint label="Editor options" />}
      accessibilityLabel="Editor options"
      class={iconButtonClass}
      style={iconButtonStyle()}
      items={displayMenu(w.diffOptions()).filter((item) => item.id !== "inline")}
      onSelect={(e) => update(e.id)}
    >
      <Icon name="SlidersHorizontal" color={colors().ink} size={14} />
    </MenuButton>
  );
}
