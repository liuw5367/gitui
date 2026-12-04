import { Icon as NativeIcon } from "app/native";

export type IconTone = "primary" | "secondary" | "muted" | "danger" | "success" | "warning" | "branch" | "accent";

export function AppIcon(props: { name: string; size?: number; tone?: IconTone }) {
  return <NativeIcon name={props.name} size={props.size} tone={props.tone} />;
}
