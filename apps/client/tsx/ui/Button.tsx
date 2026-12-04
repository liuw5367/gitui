import { Button as NativeButton, type ButtonProps } from "nsh/base";
import { split, type StyleProp, type ViewStyle } from "nsh";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";

export type ButtonTone = "primary" | "secondary" | "ghost" | "danger";

export interface AppButtonProps extends Omit<ButtonProps, "style"> {
  /** 应用内按钮语义外观。 */
  tone?: ButtonTone;
  /** 紧凑按钮使用共享控件刻度。 */
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** 共享按钮：行为、焦点和无障碍状态由 NSH 原生 Button 提供。 */
export function AppButton(props: AppButtonProps) {
  const [local, native] = split(props, ["tone", "small"] as const);
  const tone = local.tone ?? "secondary";
  const appearance = tone === "primary"
    ? { backgroundColor: color("blue"), color: color("primary-foreground"), borderColor: color("blue") }
    : tone === "danger"
      ? { backgroundColor: color("danger"), color: color("primary-foreground"), borderColor: color("danger") }
      : tone === "ghost"
        ? { backgroundColor: "transparent", color: color("text2"), borderColor: "transparent" }
        : { backgroundColor: color("btn"), color: color("text"), borderColor: color("btn-border") };
  return (
    <NativeButton
      {...native}
      class={`flex-row items-center justify-center rounded-md border px-3 ${native.class ?? ""}`}
      hoverStyle={{ backgroundColor: color("hover") }}
      style={[{ height: local.small ? metrics.buttonSmallHeight : metrics.buttonHeight, ...appearance }, native.style]}
    >
      {native.children}
    </NativeButton>
  );
}
