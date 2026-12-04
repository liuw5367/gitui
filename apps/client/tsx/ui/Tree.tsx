import { Tree as NativeTree, type TreeProps } from "nsh/base";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";

export type AppTreeProps = Omit<TreeProps, "style">;

/** Virtualized native tree with the same compact row and selected surface. */
export function AppTree(props: AppTreeProps) {
  return <NativeTree {...props} class={`min-h-0 min-w-0 ${props.class ?? ""}`} itemClass="group flex-row items-center gap-2 rounded-sm px-2 py-1 hover:bg-accent selected:bg-accent focus-visible:outline focus-visible:outline-ring" itemStyle={{ color: color("text"), fontSize: metrics.secondaryFont }} listClass="flex-col gap-0.5" />;
}
