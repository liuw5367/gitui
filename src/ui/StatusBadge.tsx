import { Badge } from "nsh-ui";
import { colors, type } from "../design/theme";
export function StatusBadge(p: { tone: "positive" | "negative" | "modified"; text: string }) {
  return (
    <Badge
      variant="secondary"
      style={{
        height: 18,
        paddingHorizontal: 4,
        paddingVertical: 0,
        backgroundColor: colors().chip,
      }}
      labelStyle={{ fontSize: type.meta, color: colors()[p.tone] }}
    >
      {p.text}
    </Badge>
  );
}
