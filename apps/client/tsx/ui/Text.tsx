import { split, Text as NativeText, type TextProps } from "nsh";
import { metrics } from "../design/metrics";
import { color } from "../design/colors";

export type AppTextTone = "primary" | "secondary" | "muted" | "inverse" | "accent" | "danger" | "branch" | "success" | "warning";

export interface AppTextProps extends TextProps {
  /** 字号档位来自 NSH 原生刻度。 */
  size?: "body" | "secondary" | "meta" | "title";
  /** 文字颜色使用 theme.json 中的语义 token。 */
  tone?: AppTextTone;
}

/** 共享文字组件：统一绑定应用主题文字色与原生字号刻度。 */
export function AppText(props: AppTextProps) {
  const [local, native] = split(props, ["size", "tone"] as const);
  const tone = local.tone ?? "primary";
  const size = local.size ?? "body";
  const fontSize =
    size === "title" ? metrics.welcomeTitleFont : size === "secondary" ? metrics.secondaryFont : size === "meta" ? metrics.metaFont : metrics.bodyFont;
  const textColor = tone === "secondary" ? color("text2")
    : tone === "muted" ? color("text3")
      : tone === "inverse" ? color("primary-foreground")
      : tone === "accent" ? color("accent-2")
      : tone === "danger" ? color("danger")
        : tone === "branch" ? color("branch-fg")
          : tone === "success" ? color("add-fg")
            : tone === "warning" ? color("tag-fg")
              : color("text");
  return <NativeText {...native} style={[{ fontSize, color: textColor }, native.style]}>{native.children}</NativeText>;
}
