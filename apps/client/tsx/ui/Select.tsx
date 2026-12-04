import { Select as NativeSelect, type SelectProps } from "nsh/base";
import { color } from "../design/colors";

export type AppSelectProps = Omit<SelectProps, "style">;

/** Styled wrapper around NSH's native Select and its platform picker behavior. */
export function AppSelect(props: AppSelectProps) {
  return <NativeSelect {...props} class={`rounded-md border ${props.class ?? ""}`} style={{ minHeight: 28, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} itemClass="px-2 py-1 hover:bg-accent focus:bg-accent selected:bg-accent" />;
}
