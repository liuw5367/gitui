import { keymap } from "nsh";
import { Kbd, KbdGroup } from "nsh-ui";
import { colors } from "../design/theme";

// 保留系统生成的显示顺序和命名。只拆分前导修饰键，方向键和功能键仍为一个键帽。
function caps(binding: string) {
  let text = keymap.label(binding);
  const parts: string[] = [];
  while (text && "⌃⌥⇧⌘".includes(text[0])) {
    parts.push(text[0]);
    text = text.slice(1);
  }
  return [...parts, ...(text.endsWith("+") ? [text] : text.split("+"))].filter(Boolean);
}
export function ShortcutCaps(p: { binding: string; changed?: boolean }) {
  return (
    <KbdGroup>
      <Each of={caps(p.binding)}>
        {(key) => (
          <Kbd style={{ backgroundColor: p.changed ? colors().selected : colors().chip }}>
            {key()}
          </Kbd>
        )}
      </Each>
    </KbdGroup>
  );
}
