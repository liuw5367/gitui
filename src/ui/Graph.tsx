import { Canvas, colorScheme } from "nsh";
import type { Lane } from "../git/graph";
import { colors, layout } from "../design/theme";

const dark = ["#74baff", "#50d9b0", "#d3a4ff", "#ffb975", "#ff92b2", "#5cd3ea"];
const light = ["#3383db", "#1aa67d", "#b275de", "#e78c36", "#de6382", "#329db7"];
export function Graph(p: {
  row: Lane;
  width: number;
  head?: boolean;
  parent?: boolean;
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
        ctx.lineWidth = 2;
        for (const i of row.incoming) {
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
        if (p.selected) ctx.lineWidth = 3;
        for (const i of row.outgoing) {
          ctx.beginPath();
          ctx.strokeStyle = color(i);
          ctx.moveTo(node, mid);
          ctx.bezierCurveTo(node, bend, x(i), bend, x(i), height);
          ctx.stroke();
        }
        if (p.parent || p.selected) {
          ctx.beginPath();
          ctx.arc(node, mid, 6, 0, Math.PI * 2);
          ctx.strokeStyle = colors().accent;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (p.head) {
          // HEAD 节点使用强调色圆环，与普通提交节点区分当前分支位置。
          ctx.beginPath();
          ctx.arc(node, mid, 5, 0, Math.PI * 2);
          ctx.fillStyle = colors().accent;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(node, mid, 2, 0, Math.PI * 2);
          ctx.fillStyle = colors().canvas;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(node, mid, 4, 0, Math.PI * 2);
          ctx.fillStyle = row.outgoing.length > 1 ? colors().canvas : color(row.column);
          ctx.fill();
          ctx.strokeStyle = color(row.column);
          ctx.stroke();
        }
      }}
    />
  );
}
