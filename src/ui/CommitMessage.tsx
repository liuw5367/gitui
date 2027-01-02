import { Input } from "nsh/base";
import { signal, token, View } from "nsh";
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
  const focused = signal(false);
  return (
    <View
      testID="commit-message"
      style={{
        height: p.height,
        minHeight: 0,
        flexShrink: 0,
        borderRadius: token("input-radius"),
        borderWidth: 1,
        borderColor: focused() ? colors().accent : colors().line,
        backgroundColor: colors().canvas,
      }}
    >
      <Input
        ref={(node) => p.bind?.(node)}
        multiline
        scrollbar={false}
        autoCorrect={false}
        accessibilityLabel={p.label}
        placeholder={p.placeholder}
        value={p.value}
        onFocus={() => {
          focused.set(true);
          p.focus?.();
        }}
        onBlur={() => {
          focused.set(false);
          p.blur?.();
        }}
        onChange={(e) => p.edit(e.value)}
        style={{
          flex: 1,
          minHeight: 0,
          paddingHorizontal: token("input-padding-x-md"),
          paddingVertical: 8,
          color: colors().ink,
          placeholderColor: colors().muted,
          caretColor: colors().accent,
          selectionColor: colors().selected,
          fontFamily: uiFamily(),
          fontSize: type.body,
        }}
      />
    </View>
  );
}
