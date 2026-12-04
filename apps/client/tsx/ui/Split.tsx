import { ResizablePanel, ResizablePanelGroup, type ResizablePanelGroupProps, type ResizablePanelProps } from "nsh/base";
import { color } from "../design/colors";

export function Split(props: ResizablePanelGroupProps) {
  return <ResizablePanelGroup {...props} class={`min-h-0 min-w-0 ${props.class ?? ""}`} handleClass="group w-2 hover:bg-transparent active:bg-transparent" handleStyle={{ backgroundColor: "transparent" }} handleThumbClass="rounded-full bg-border opacity-50" />;
}

export function SplitPane(props: ResizablePanelProps) {
  return <ResizablePanel {...props} class={`min-h-0 min-w-0 overflow-hidden ${props.class ?? ""}`} style={[{ backgroundColor: color("content") }, props.style]} />;
}
