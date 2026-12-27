import { Canvas, colorScheme } from "nsh";
import type { Lane } from "../git/graph";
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
  focus: Set<string>;
  selected?: boolean;
}) {
  return (
    <Canvas
      style={{ width: p.width, height: layout.historyRow }}
      draw={(ctx, { height }) => {
        const row = p.row,
          mid = height / 2,
          bend = height * 0.75;
        const x = (i: number) => 7 + i * 12;
        const palette = colorScheme() === "dark" ? dark : light;
        const color = (i: number) => palette[i % palette.length];
        const node = x(row.column);
        function edge(id: string) {
          const active = p.focus.has(id);
          ctx.lineWidth = active ? 3 : 1.8;
          ctx.globalAlpha = p.focus.size && !active ? 0.48 : 1;
        }
        for (const [index, i] of row.incoming.entries()) {
          edge(row.incomingIds[index]);
          ctx.beginPath();
          ctx.strokeStyle = color(i);
          ctx.moveTo(x(i), 0);
          ctx.lineTo(x(i), i === row.column ? mid : height);
          ctx.stroke();
        }
        // 窄栏外的节点不连到错误列。仍绘制窗口内的贯穿线，并在边缘标注溢出。
        if (node + 5 > p.width) {
          ctx.fillStyle = colors().accent;
          ctx.fillRect(p.width - 4, mid - 3, 4, 6);
          return;
        }
        for (const [index, i] of row.outgoing.entries()) {
          edge(row.outgoingIds[index]);
          ctx.beginPath();
          ctx.strokeStyle = color(i);
          ctx.moveTo(node, mid);
          ctx.bezierCurveTo(node, bend, x(i), bend, x(i), height);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        const ring = (radius: number, tint: string, width: number) => {
          ctx.beginPath();
          ctx.arc(node, mid, radius, 0, Math.PI * 2);
          ctx.strokeStyle = tint;
          ctx.lineWidth = width;
          ctx.stroke();
        };
        if (p.selected) ring(6, colors().accent, 2);
        else if (p.parent || p.child) ring(5.5, p.parent ? colors().accent : color(row.column), 1);
        const tint = p.head ? colors().accent : color(row.column);
        ctx.beginPath();
        ctx.arc(node, mid, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = row.merge ? colors().canvas : tint;
        ctx.fill();
        ring(3.4, tint, p.head ? 2.4 : 1.4);
        if (p.head) ring(1.3, row.merge ? tint : colors().canvas, 1.4);
      }}
    />
  );
}
