import { token } from "nsh";
import { colors } from "../design/theme";

// 设置页卡片统一使用画布背景、圆角和分隔线边框。
export function card() {
  return {
    borderRadius: token("card-radius"),
    borderWidth: 1,
    borderColor: colors().line,
    backgroundColor: colors().canvas,
  };
}
