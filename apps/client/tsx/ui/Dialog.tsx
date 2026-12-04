import { Overlay, View } from "nsh";
import { AppButton } from "./Button";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface AppDialogProps {
  title: string;
  children?: import("nsh").JSX.Element;
  footer?: import("nsh").JSX.Element;
  closeLabel?: string;
  onClose?: () => void;
  dismissable?: boolean;
  width?: number;
  height?: number;
}

/** Native modal panel. Mount it inside an NSH `<If>` while it is open. */
export function AppDialog(props: AppDialogProps) {
  return (
    <Overlay
      class="z-50 flex-1 items-center justify-center"
      style={{ backgroundColor: color("overlay") }}
      onPressOutside={props.dismissable ? props.onClose : undefined}
      onCancel={props.dismissable ? props.onClose : undefined}
    >
      <View
        class="overflow-hidden rounded-xl border shadow-lg"
        style={{ width: props.width ?? 560, height: props.height, borderColor: color("line-strong"), backgroundColor: color("panel") }}
      >
        <View class="flex-row items-center justify-between border-b px-4" style={{ height: 48, borderColor: color("line") }}>
          <AppText size="secondary" class="font-semibold">{props.title}</AppText>
          {props.onClose ? <AppButton small tone="ghost" accessibilityLabel={props.closeLabel ?? "Close"} onPress={props.onClose}><AppText>×</AppText></AppButton> : null}
        </View>
        <View class="min-h-0 flex-1 p-4">{props.children}</View>
        {props.footer ? <View class="flex-row justify-end gap-2 border-t p-3" style={{ borderColor: color("line") }}>{props.footer}</View> : null}
      </View>
    </Overlay>
  );
}
