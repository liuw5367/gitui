import { t } from "../../settings/i18n";
import type { DiffViewStyles, MenuButtonItem } from "nsh/base";
import { colors } from "../../design/theme";
import { families, sizes, spacings, type Preferences } from "./preferences";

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

export function displayMenu(p: Preferences): MenuButtonItem[] {
  return [
    {
      id: "inline",
      label: t("Inline differences"),
      items: ["word", "char", "none"].map((id, i) => ({
        id,
        label: ["Word", "Character", "None"][i],
        checked: p.inline === id,
      })),
    },
    {
      id: "family",
      label: t("Font family"),
      items: [...new Set([...families, p.family])].map((label) => ({
        id: "face" + label,
        label,
        checked: label === p.family,
      })),
    },
    {
      id: "spacing",
      label: t("Line spacing"),
      items: spacings.map((n) => ({
        id: "gap" + n,
        label: "+" + n + " pt",
        checked: n === p.spacing,
      })),
    },
    {
      id: "font",
      label: t("Font size"),
      items: sizes.map((size) => ({
        id: "size" + size,
        label: size + " pt",
        checked: size === p.size,
      })),
    },
    { id: "syntax", label: t("Syntax highlighting"), checked: p.syntax },
    { id: "numbers", label: t("Line numbers"), checked: p.numbers },
    { id: "wrap", label: t("Soft wrap"), checked: p.wrap },
  ];
}

export function displayChange(id: string, p: Preferences): Partial<Preferences> | undefined {
  if (id === "word" || id === "char" || id === "none") return { inline: id };
  if (id === "wrap" || id === "numbers" || id === "syntax") return { [id]: !p[id] };
  if (id.startsWith("face") && families.includes(id.slice(4))) return { family: id.slice(4) };
  if (id.startsWith("gap") && spacings.includes(Number(id.slice(3))))
    return { spacing: Number(id.slice(3)) };
  if (id.startsWith("size") && sizes.includes(Number(id.slice(4))))
    return { size: Number(id.slice(4)) };
}
