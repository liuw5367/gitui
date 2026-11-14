import { activeCount } from "../settings/i18n";
import { createMotion, effect, View } from "nsh";
import { colors, glyph, layout } from "../design/theme";
import { Button, Label } from "./Controls";
import { Icon } from "./Icon";

const states = {
  idle: { icon: "GitBranch", tone: "muted" },
  reading: { icon: "RefreshCw", tone: "muted" },
  writing: { icon: "RefreshCw", tone: "accent" },
  success: { icon: "CircleCheck", tone: "positive" },
  error: { icon: "CircleAlert", tone: "negative" },
} as const;

export function StatusLine(p: {
  state: keyof typeof states;
  message: string;
  count: number;
  cancelPush?: () => void;
}) {
  const style = () => states[p.state];
  const motion = createMotion();
  const busy = () => p.state === "reading" || p.state === "writing";
  effect(() => {
    if (!busy()) return;
    void motion.play("spin");
    return () => motion.reset();
  });
  return (
    <View
      class="flex-row items-center px-2 gap-2"
      style={{
        height: layout.status,
        backgroundColor: p.state === "error" ? colors().removal : colors().toolbar,
        borderTopWidth: 1,
        borderColor: colors().line,
      }}
    >
      <View class="flex-1 flex-row items-center gap-2 px-1" style={{ height: layout.status - 2 }}>
        <View style={motion.style}>
          <Icon name={style().icon} size={glyph.small} color={colors()[style().tone]} />
        </View>
        <Label
          grow
          bold={p.state === "error" || p.state === "writing"}
          size="meta"
          tone={style().tone}
          text={p.message}
        />
        <If when={p.count}>
          <Label text={activeCount(p.count)} tone="accent" size="small" />
        </If>
      </View>
      <If when={p.cancelPush}>
        <Button label="Cancel push" action={() => p.cancelPush?.()} />
      </If>
    </View>
  );
}
