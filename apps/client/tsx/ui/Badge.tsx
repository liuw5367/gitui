import { View } from "nsh";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface BadgeProps {
  /** 标签中显示的状态或名称。 */
  children?: string | import("nsh").JSX.Element;
  /** 使用分支、成功或警告语义色。 */
  tone?: "branch" | "success" | "warning";
}

/** 共享状态徽标。 */
export function Badge(props: BadgeProps) {
  const tone = props.tone ?? "branch";
  const backgroundColor = tone === "success" ? color("add-bg") : tone === "warning" ? color("tag-bg") : color("branch-bg");
  return <View class="rounded px-2 py-0.5" style={{ backgroundColor }}><AppText size="meta" tone={tone}>{props.children}</AppText></View>;
}
