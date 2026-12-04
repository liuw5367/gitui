import { View } from "nsh";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface KeyValueProps {
  label: string;
  value: string;
  mono?: boolean;
  selectable?: boolean;
}

export function KeyValue(props: KeyValueProps) {
  return (
    <View class="flex-row items-start justify-between gap-3 py-1">
      <AppText size="meta" tone="muted">{props.label}</AppText>
      <AppText class={`min-w-0 flex-1 text-right ${props.mono ? "font-mono" : ""}`} selectable={props.selectable ?? false} style={{ color: color("text") }}>{props.value}</AppText>
    </View>
  );
}

export function KeyValueGroup(props: { rows: KeyValueProps[]; class?: string }) {
  return (
    <View class={`flex-col ${props.class ?? ""}`}>
      {props.rows.map((row) => (
        <View key={row.label} class="border-b" style={{ borderColor: color("line-soft") }}>
          <KeyValue {...row} />
        </View>
      ))}
    </View>
  );
}
