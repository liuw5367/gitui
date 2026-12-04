import { View } from "nsh";
import { Progress } from "nsh/base";
import { AppText } from "./Text";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";

export type FeedbackTone = "info" | "warning" | "danger" | "accent" | "neutral" | "success";

export interface BannerProps {
  message: string;
  tone?: FeedbackTone;
  icon?: import("nsh").JSX.Element;
  actions?: import("nsh").JSX.Element;
  class?: string;
}

/** Inline status banner. */
export function Banner(props: BannerProps) {
  const tone = props.tone ?? "info";
  const background = tone === "danger" ? color("del-bg")
    : tone === "warning" ? color("hunk-bg")
      : tone === "success" ? color("add-bg")
        : tone === "accent" ? color("tag-bg")
          : tone === "neutral" ? color("panel2") : color("panel");
  const foreground = tone === "danger" ? color("del-fg")
    : tone === "warning" ? color("warn")
      : tone === "success" ? color("add-fg")
        : color("text2");
  return (
    <View class={`flex-row items-center gap-2 rounded-md px-3 ${props.class ?? ""}`} style={{ minHeight: 32, backgroundColor }}>
      {props.icon}
      <View class="min-w-0 flex-1"><AppText size="secondary" style={{ color: foreground }}>{props.message}</AppText></View>
      {props.actions}
    </View>
  );
}

export function AppProgress(props: { value?: number | null; class?: string }) {
  return <Progress value={props.value ?? undefined} class={props.class ?? "w-full"} style={{ height: 4 }} />;
}

export function AppCard(props: { children?: import("nsh").JSX.Element; class?: string }) {
  return <View class={`w-full rounded-xl border p-4 ${props.class ?? ""}`} style={{ borderColor: color("line"), backgroundColor: color("panel") }}>{props.children}</View>;
}

export function EmptyState(props: { title: string; description?: string; action?: import("nsh").JSX.Element; icon?: import("nsh").JSX.Element }) {
  return (
    <View class="flex-col items-center justify-center gap-2 rounded-lg border p-6" style={{ backgroundColor: color("panel"), borderColor: color("line-soft"), minHeight: metrics.welcomeRepoRowHeight * 2 }}>
      {props.icon}
      <AppText size="secondary" class="font-medium">{props.title}</AppText>
      {props.description ? <AppText size="meta" tone="muted" class="text-center">{props.description}</AppText> : null}
      {props.action}
    </View>
  );
}
