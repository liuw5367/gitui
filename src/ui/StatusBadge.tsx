import { Badge } from "nsh-ui";
export function StatusBadge(p: { tone: "positive" | "negative" | "modified"; text: string }) {
  return (
    <Badge
      variant={
        p.tone === "positive" ? "success" : p.tone === "negative" ? "destructive" : "warning"
      }
    >
      {p.text}
    </Badge>
  );
}
