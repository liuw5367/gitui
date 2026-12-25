import { Button } from "../Controls";
import type { Preferences } from "./preferences";

export function LayoutButton(p: {
  mode: Preferences["mode"];
  change: (mode: Preferences["mode"]) => void;
}) {
  const split = () => p.mode === "Split";
  return (
    <Button
      compact
      selected={split()}
      label={split() ? "Switch to unified diff" : "Switch to split diff"}
      icon={split() ? "Columns2" : "Rows2"}
      action={() => p.change(split() ? "Unified" : "Split")}
    />
  );
}
