import { split } from "nsh";
import { Input, type InputProps } from "nsh/base";
import { AppField, type AppFieldProps } from "./Field";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";

export function TextInput(props: AppFieldProps) {
  return <AppField {...props} />;
}

export function TextArea(props: InputProps & { rows?: number }) {
  const [local, input] = split(props, ["rows"] as const);
  return <Input {...input} multiline class="min-h-20 rounded-md border p-2" style={{ minHeight: (local.rows ?? 4) * metrics.bodyFont * 1.6, fontSize: metrics.bodyFont, backgroundColor: color("field"), borderColor: color("field-border"), color: color("text") }} />;
}
