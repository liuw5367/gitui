import { Checkbox } from "nsh-ui";
import { t } from "../settings/i18n";
import { Hint } from "./Controls";

export type State = boolean | "mixed";
export function selectionState(count: number, total: number): State {
  return count === 0 ? false : count === total ? true : "mixed";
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
      size={p.small ? "sm" : undefined}
      checked={p.checked === true}
      indeterminate={p.checked === "mixed"}
      disabled={p.disabled}
      class="items-center"
      style={{ flexShrink: 1 }}
      onChange={() => p.action()}
    >
      {t(p.label)}
    </Checkbox>
  );
}
