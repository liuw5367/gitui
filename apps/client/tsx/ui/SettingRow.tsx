import { View } from "nsh";
import { AppText } from "./Text";
import { color } from "../design/colors";

export function SettingRow(props: { title: string; description?: string; control: import("nsh").JSX.Element; class?: string }) {
  return (
    <View class={`flex-row items-center justify-between gap-4 border-b py-3 ${props.class ?? ""}`} style={{ borderColor: color("line-soft") }}>
      <View class="min-w-0 flex-1 flex-col gap-1">
        <AppText size="secondary" class="font-medium">{props.title}</AppText>
        {props.description ? <AppText size="meta" tone="muted">{props.description}</AppText> : null}
      </View>
      {props.control}
    </View>
  );
}
