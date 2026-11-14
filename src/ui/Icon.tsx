import { glyph } from "../design/theme";
import { Image } from "nsh";
import * as icons from "./lucide";

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName; size?: number; color?: string }) {
  return (
    <Image
      src={icons[props.name]}
      style={{
        width: props.size ?? glyph.normal,
        height: props.size ?? glyph.normal,
        tintColor: props.color,
      }}
    />
  );
}
