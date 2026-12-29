import { reduceMotion } from "nsh";
import { Spinner as Activity } from "nsh-ui";
import { colors, type Tone } from "../design/theme";
import { Icon } from "./Icon";

export function Spinner(p: { size: number; tone?: Tone }) {
  const color = () => colors()[p.tone ?? "accent"];
  // 官方 Spinner 在减少动态效果时仍会旋转，沿用静态图标。
  return (
    <If when={!reduceMotion()} else={<Icon name="RefreshCw" size={p.size} color={color()} />}>
      <Activity
        class={"shrink-0 text-[" + color() + "]"}
        style={{ width: p.size, height: p.size }}
      />
    </If>
  );
}
