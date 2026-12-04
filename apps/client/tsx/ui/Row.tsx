import { Button } from "nsh/base";
import { View } from "nsh";
import { AppText } from "./Text";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";

export interface RowProps {
  title: string;
  subtitle?: string;
  leading?: import("nsh").JSX.Element;
  trailing?: import("nsh").JSX.Element;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  class?: string;
}

export function Row(props: RowProps) {
  return (
    <Button
      onPress={props.onPress}
      selected={props.selected}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel ?? props.title}
      class={`flex-row items-center gap-2 rounded-md px-2 text-left ${props.class ?? ""}`}
      style={{ minHeight: props.subtitle ? metrics.welcomeRepoRowHeight : 28, backgroundColor: props.selected ? color("sel") : "transparent" }}
      hoverStyle={{ backgroundColor: color("hover") }}
    >
      {props.leading}
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <AppText class="font-medium" numberOfLines={1}>{props.title}</AppText>
        {props.subtitle ? <AppText size="meta" tone="muted" numberOfLines={1}>{props.subtitle}</AppText> : null}
      </View>
      {props.trailing}
    </Button>
  );
}
