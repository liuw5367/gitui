import { split, View } from "nsh";
import { Input as NativeInput, type InputProps } from "nsh/base";
import { metrics } from "../design/metrics";
import { AppText } from "./Text";
import { color } from "../design/colors";

export interface AppFieldProps extends Omit<InputProps, "style" | "class"> {
  /** 字段标题和原生输入框一起构成一个表单项。 */
  label?: string;
  /** 宽度不足时允许字段占满当前表单列。 */
  class?: string;
}

/** 共享单行字段，保留原生输入法、焦点、选择和提交行为。 */
export function AppField(props: AppFieldProps) {
  const [field, input] = split(props, ["label", "class"] as const);
  return (
    <View class={`flex-col gap-1 ${field.class ?? ""}`}>
      {field.label ? <AppText size="secondary" tone="secondary">{field.label}</AppText> : null}
      <NativeInput
        {...input}
        class="rounded-md border px-2 focus:border-ring"
        style={{ height: metrics.fieldHeight, fontSize: metrics.bodyFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }}
      />
    </View>
  );
}
