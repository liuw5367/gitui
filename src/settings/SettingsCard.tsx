import { token } from "nsh";
import { Card, CardContent, Field, FieldContent, FieldLabel } from "nsh-ui";
import type { JSX } from "nsh/types";

export function SettingsCard(p: { children?: JSX.Element }) {
  return (
    <Card>
      <CardContent style={{ gap: token("card-gap") }}>{p.children}</CardContent>
    </Card>
  );
}

// 设置行保留右侧控件的宽度，标签与说明由 Field 关联到控件。
export function SettingsField(p: { label: string; minHeight?: number; children?: JSX.Element }) {
  return (
    <Field orientation="horizontal" style={{ minHeight: p.minHeight }}>
      <FieldContent>
        <FieldLabel>{p.label}</FieldLabel>
      </FieldContent>
      {p.children}
    </Field>
  );
}
