import { Canvas, colorScheme } from "nsh";
import { focusedEdge, type GraphFocus, type Lane } from "../git/graph";
import { colors, layout } from "../design/theme";

const dark = [
  "#74baff",
  "#50d9b0",
  "#d3a4ff",
  "#ff92b2",
  "#5cd3ea",
  "#b8b6ff",
  "#ffb975",
  "#c4dc82",
];
const light = [
  "#3383db",
  "#1aa67d",
  "#b275de",
  "#de6382",
  "#329db7",
  "#6366cf",
  "#d87c29",
  "#809a31",
];
export function Graph(p: {
  row: Lane;
  width: number;
  head?: boolean;
  parent?: boolean;
  child?: boolean;
  focus?: GraphFocus;
  index: number;
  selected?: boolean;
  folded?: boolean;
}) {
  return (
    <Canvas
      style={{ width: p.width, height: layout.historyRow }}
      draw={(ctx, { height }) => {
        const row = p.row,
          mid = height / 2,
          bend = height * 0.75;
        const x = (i: number) => 8 + i * 12;
        const palette = colorScheme() === "dark" ? dark : light;
        const color = (i: number) => palette[i % palette.length];
        const node = x(row.column);
        const outside = node + 6 > p.width;
        function edge(id: string, outgoing: boolean, tone: number) {
          const active = focusedEdge(p.focus, p.index, id, outgoing);
          ctx.lineWidth = active ? 2.8 : 1.6;
          ctx.globalAlpha = active ? 1 : !p.focus ? 0.82 : p.focus.hover ? 0.38 : 0.65;
          ctx.strokeStyle = color(tone);
          ctx.beginPath();
        }
        for (const [index, i] of row.incoming.entries()) {
          if (x(i) > p.width) continue;
          edge(row.incomingIds[index], false, row.incomingTones[index]);
          ctx.moveTo(x(i), 0);
          ctx.lineTo(x(i), i === row.column || i === row.join?.column ? mid : height);
          ctx.stroke();
        }
        if (row.join) {
          const from = Math.min(x(row.join.column), p.width + 4);
          edge(row.join.id, false, row.join.tone);
          ctx.moveTo(from, mid);
          ctx.bezierCurveTo(from, bend, node, bend, node, height);
          ctx.stroke();
        }
        // 窗口外的节点仍可能回到可见父列。仅裁剪连接线，不能丢掉这一段或伪造边缘节点。
        for (const [index, i] of row.outgoing.entries()) {
          if (outside && x(i) > p.width) continue;
          edge(row.outgoingIds[index], true, row.outgoingTones[index]);
          const from = Math.min(node, p.width + 4),
            to = Math.min(x(i), p.width + 4);
          ctx.moveTo(from, mid);
          if (from === to) ctx.lineTo(to, height);
          else ctx.bezierCurveTo(from, bend, to, bend, to, height);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        if (outside) {
          ctx.fillStyle = p.selected || p.head ? colors().accent : color(row.tone);
          ctx.fillRect(p.width - 4, mid - 3, 4, 6);
          return;
        }
        if (p.folded) {
          ctx.fillStyle = color(row.tone);
          for (const y of [-4, 0, 4]) ctx.fillRect(node - 2, mid + y - 1, 4, 2);
          return;
        }
        const ring = (radius: number, tint: string, width: number) => {
          ctx.beginPath();
          ctx.arc(node, mid, radius, 0, Math.PI * 2);
          ctx.strokeStyle = tint;
          ctx.lineWidth = width;
          ctx.stroke();
        };
        if (p.selected) ring(6.4, colors().accent, 1.8);
        else if (p.focus?.index === p.index) ring(6, colors().accent, 1.5);
        else if (p.parent || p.child) ring(5.5, p.parent ? colors().accent : color(row.tone), 1);
        const tint = p.head ? colors().accent : color(row.tone);
        ctx.beginPath();
        const radius = p.head ? 4.1 : row.merge ? 3.8 : 3;
        ctx.arc(node, mid, radius, 0, Math.PI * 2);
        ctx.fillStyle = row.merge ? colors().canvas : tint;
        ctx.fill();
        ring(radius, tint, row.merge || p.head ? 2 : 1.2);
        if (p.head) ring(1.3, row.merge ? tint : colors().canvas, 1.4);
      }}
    />
  );
}
