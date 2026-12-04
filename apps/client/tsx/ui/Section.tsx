import { View } from "nsh";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface SectionProps {
  /** 区域标题。 */
  title: string;
  /** 可选说明文案。 */
  description?: string;
  /** 区域内容。 */
  children?: import("nsh").JSX.Element;
}

/** 共享内容区块，标题、辅助说明与内容保持一致的层级。 */
export function Section(props: SectionProps) {
  return (
    <View class="flex-col gap-2 border-b py-4" style={{ borderColor: color("line-soft") }}>
      <AppText size="secondary" class="font-semibold">{props.title}</AppText>
      {props.description ? <AppText size="meta" tone="muted">{props.description}</AppText> : null}
      {props.children}
    </View>
  );
}
