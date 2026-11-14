import { Image } from "nsh";
import type { Lane } from "../git/graph";
import { colors, layout } from "../design/theme";

const palette = ["#3383db", "#1aa67d", "#b275de", "#e78c36", "#de6382", "#329db7"];
function drawing(row: Lane, width: number) {
  const x = (i: number) => 7 + i * 12;
  const color = (i: number) => palette[i % palette.length];
  const h = layout.historyRow,
    mid = h / 2,
    bend = h * 0.75;
  const node = x(row.column);
  let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + width + "' height='" + h + "'>";
  for (const i of row.incoming)
    svg +=
      "<path stroke='" +
      color(i) +
      "' stroke-width='2' d='M" +
      x(i) +
      " 0V" +
      (i === row.column ? mid : h) +
      "'/>";
  for (const i of row.outgoing)
    svg +=
      "<path fill='none' stroke='" +
      color(i) +
      "' stroke-width='2' d='M" +
      node +
      " " +
      mid +
      "C" +
      node +
      " " +
      bend +
      " " +
      x(i) +
      " " +
      bend +
      " " +
      x(i) +
      " " +
      h +
      "'/>";
  svg +=
    "<circle cx='" +
    node +
    "' cy='" +
    mid +
    "' r='4' fill='" +
    (row.outgoing.length > 1 ? colors().canvas : color(row.column)) +
    "' stroke='" +
    color(row.column) +
    "' stroke-width='2'/></svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

export function Graph(p: { row: Lane; width: number }) {
  return (
    <Image src={drawing(p.row, p.width)} style={{ width: p.width, height: layout.historyRow }} />
  );
}
