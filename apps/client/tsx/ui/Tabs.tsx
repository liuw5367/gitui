import { Tab, Tabs as NativeTabs } from "nsh/base";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface TabOption {
  id: string;
  label: string;
  disabled?: boolean;
}

export function Tabs(props: { options: TabOption[]; value: string; onChange: (value: string) => void; accessibilityLabel: string; class?: string }) {
  return (
    <NativeTabs orientation="horizontal" accessibilityLabel={props.accessibilityLabel} class={`flex-row items-end gap-4 border-b ${props.class ?? ""}`} style={{ borderColor: color("line-soft") }} indicatorClass="absolute bottom-0 h-0.5 rounded-full bg-primary" >
      {props.options.map((option) => (
        <Tab key={option.id} selected={props.value === option.id} disabled={option.disabled} onPress={() => props.onChange(option.id)} class="flex-col justify-end py-2">
          <AppText size="secondary" tone={props.value === option.id ? "primary" : "secondary"}>{option.label}</AppText>
        </Tab>
      ))}
    </NativeTabs>
  );
}
