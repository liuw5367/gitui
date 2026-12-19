import { Image } from "nsh";
import type { Lane } from "../git/graph";
import { colors } from "../design/theme";

const palette = ["#3383db","#1aa67d","#b275de","#e78c36","#de6382","#329db7"];
function drawing(row:Lane, width:number) {
  const x = (i:number) => 7+i*12;
  const color = (i:number) => palette[i%palette.length];
  const node = x(row.column);
  let svg = "<svg xmlns='http://www.w3.org/2000/svg' width='"+width+"' height='32'>";
  for (const i of row.incoming)
    svg += "<path stroke='"+color(i)+"' stroke-width='2' d='M"+x(i)+" 0V"+(i===row.column?16:32)+"'/>";
  for (const i of row.outgoing)
    svg += "<path fill='none' stroke='"+color(i)+"' stroke-width='2' d='M"+node+" 16C"+node+" 24 "+x(i)+" 24 "+x(i)+" 32'/>";
  svg += "<circle cx='"+node+"' cy='16' r='4' fill='"+(row.outgoing.length>1?colors().canvas:color(row.column))+"' stroke='"+color(row.column)+"' stroke-width='2'/></svg>";
  return "data:image/svg+xml,"+encodeURIComponent(svg);
}

export function Graph(p:{row:Lane;width:number}) {
  return <Image src={drawing(p.row,p.width)} style={{width:p.width,height:32}} />;
}
