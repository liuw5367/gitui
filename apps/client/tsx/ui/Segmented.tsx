import { View } from "nsh";
import { AppButton } from "./Button";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface SegmentOption {
  id: string;
  label: string;
  disabled?: boolean;
}

export function Segmented(props: { options: SegmentOption[]; value: string; onChange: (value: string) => void; class?: string }) {
  return (
    <View class={`flex-row gap-1 rounded-md p-1 ${props.class ?? ""}`} style={{ backgroundColor: color("panel2") }}>
      {props.options.map((option) => (
        <AppButton key={option.id} small class="flex-1" tone={props.value === option.id ? "secondary" : "ghost"} selected={props.value === option.id} disabled={option.disabled} onPress={() => props.onChange(option.id)}>
          <AppText size="secondary">{option.label}</AppText>
        </AppButton>
      ))}
    </View>
  );
}
