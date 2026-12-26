import { Checkbox } from "nsh/base";
import { colorScheme } from "nsh";
import { colors, focusRing } from "../design/theme";
import { t } from "../settings/i18n";
import { Icon } from "./Icon";
import { Label, Hint } from "./Controls";

export type State = boolean | "mixed";
export function selectionState(count: number, total: number): State {
  return count === 0 ? false : count === total ? true : "mixed";
}
export function boxStyle(state: State) {
  const dark = colorScheme() === "dark";
  return {
    width: 14,
    height: 14,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: state ? colors().accent : dark ? "#383A40" : "#FFFFFF",
    borderWidth: 1,
    borderColor: state ? colors().accent : dark ? "#797C84" : "#A4A8B0",
  };
}
export function Mark(p: { state: State }) {
  return (
    <If when={p.state !== false}>
      <Icon name={p.state === "mixed" ? "Minus" : "Check"} size={12} color={colors().contrast} />
    </If>
  );
}
export function Check(p: {
  label: string;
  name?: string;
  hint?: string;
  checked: State;
  disabled?: boolean;
  action: () => void;
  small?: boolean;
}) {
  return (
    <Checkbox
      tooltip={p.hint ? <Hint label={p.hint} /> : undefined}
      accessibilityLabel={p.name ?? p.label}
      focusVisibleStyle={focusRing()}
      checked={p.checked === true}
      indeterminate={p.checked === "mixed"}
      disabled={p.disabled}
      class="flex-row items-center gap-1.5 disabled:opacity-50 active:opacity-70"
      style={{ flexShrink: 1, minHeight: 18 }}
      indicatorClass="items-center justify-center"
      indicatorStyle={boxStyle(p.checked)}
      indicator={<Mark state={p.checked} />}
      onChange={() => p.action()}
    >
      <Label text={t(p.label)} size={p.small ? "meta" : "body"} />
    </Checkbox>
  );
}
