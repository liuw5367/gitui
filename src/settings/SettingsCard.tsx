import { token } from "nsh";
import {
  Card,
  CardContent,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  ThemeScope,
} from "nsh-ui";
import type { JSX } from "nsh/types";

export function SettingsCard(p: { children?: JSX.Element; rows?: boolean }) {
  return (
    <ThemeScope tokens={p.rows ? { "card-padding": "12px" } : {}}>
      <Card>
        <CardContent style={{ gap: p.rows ? 0 : token("card-gap") }}>{p.children}</CardContent>
      </Card>
    </ThemeScope>
  );
}

// 普通行保留最小高度，说明换行时随内容增高。卡片末行隐藏分隔线。
export function SettingsField(p: { label: string; description?: string; children?: JSX.Element }) {
  return (
    <Field
      orientation="horizontal"
      class="border-b border-border last:border-b-0 py-1"
      style={{ minHeight: 44, alignItems: "center" }}
    >
      <FieldContent style={{ marginTop: 0 }}>
        <FieldLabel>{p.label}</FieldLabel>
        <If when={!!p.description}>
          <FieldDescription>{p.description}</FieldDescription>
        </If>
      </FieldContent>
      {p.children}
    </Field>
  );
}
