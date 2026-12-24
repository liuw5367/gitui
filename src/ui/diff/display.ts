import { colors } from "../../design/theme";
import type { DiffViewStyles } from "nsh/base";

export function diffStyles(): DiffViewStyles {
  const c = colors();
  return {
    lineAdded: { backgroundColor: c.addition },
    lineDeleted: { backgroundColor: c.removal },
    wordAdded: { backgroundColor: c.inlineAddition },
    wordDeleted: { backgroundColor: c.inlineRemoval },
    lineNumber: { color: c.muted },
    lineNumberAdded: { color: c.positive },
    lineNumberDeleted: { color: c.negative },
    separator: { backgroundColor: c.sidebar, color: c.muted },
    filler: { backgroundColor: c.toolbar },
  };
}
