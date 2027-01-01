import { Textarea, type TextareaRef } from "nsh-ui";

export function CommitMessage(p: {
  value: string;
  placeholder: string;
  label: string;
  height: number;
  edit: (text: string) => void;
  bind?: (node: TextareaRef) => void;
  focus?: () => void;
  blur?: () => void;
}) {
  return (
    <Textarea
      ref={(node) => p.bind?.(node)}
      size="md"
      autoCorrect={false}
      accessibilityLabel={p.label}
      placeholder={p.placeholder}
      value={p.value}
      onFocus={() => p.focus?.()}
      onBlur={() => p.blur?.()}
      onChange={(e) => p.edit(e.value)}
      style={{
        height: p.height,
        minHeight: 0,
        flexShrink: 1,
      }}
    />
  );
}
