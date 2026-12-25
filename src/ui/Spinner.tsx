import { createMotion, effect, reduceMotion, View } from "nsh";
import { colors, type Tone } from "../design/theme";
import { Icon } from "./Icon";

export function Spinner(p: { size: number; tone?: Tone }) {
  const motion = createMotion();
  effect(() => {
    if (!reduceMotion()) void motion.play("spin");
    return () => motion.reset();
  });
  return (
    <View class="shrink-0" style={motion.style}>
      <Icon name="RefreshCw" size={p.size} color={colors()[p.tone ?? "accent"]} />
    </View>
  );
}
