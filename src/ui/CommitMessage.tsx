import { Input } from "nsh/base";
import type { InputRef } from "nsh/types";
import { uiFamily } from "../design/appearance";
import { colors, type } from "../design/theme";

export function CommitMessage(p: {
  value: string;
  placeholder: string;
  label: string;
  height: number;
  edit: (text: string) => void;
  bind?: (node: InputRef) => void;
  focus?: () => void;
  blur?: () => void;
}) {
  return (
    <Input
      ref={(node) => p.bind?.(node)}
      multiline
      accessibilityLabel={p.label}
      placeholder={p.placeholder}
      value={p.value}
      onFocus={() => p.focus?.()}
      onBlur={() => p.blur?.()}
      onChange={(e) => p.edit(e.value)}
      style={{
        height: p.height,
        padding: 8,
        borderRadius: 6,
        backgroundColor: colors().canvas,
        borderWidth: 1,
        borderColor: colors().line,
        color: colors().ink,
        fontFamily: uiFamily(),
        fontSize: type.body,
      }}
    />
  );
}
