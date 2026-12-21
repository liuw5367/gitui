import { commits, format } from "./parse";
import type { Git } from "./executor";

import { historyDefaults } from "../settings/performance";
export interface HistoryQuery { file?:{path:string;revision:string} | null; text: string; branches?: string[]; authors?: string[] }

// 与默认历史使用同一拓扑顺序。只流式统计对象 ID，不保留整仓提交内容。
export async function historyOffset(git:Git,sha:string,pageSize:number) {
  let tail="",position=0,offset=-1;
  await git.run(["rev-list","--topo-order","--all","--"],{chunk:text=>{
    if(offset>=0) return;
    const lines=(tail+text).split("\n");
    tail=lines.pop()!;
    for(const line of lines) {
      if(line===sha) {
        offset=position-position%pageSize;
        break;
      }
      position++;
    }
  }});
  if(offset<0) throw Error("Target moved. Refresh and retry.");
  return offset;
}

export async function history(git: Git, query: HistoryQuery, offset: number, pageSize=historyDefaults.pageSize) {
  const text = query.text.trim();
  const args = ["log","--no-show-signature","--topo-order","-z","--format="+format,
    "--skip="+offset,"--max-count="+(pageSize+1),"--fixed-strings","--regexp-ignore-case"];
  if (query.file) {
    // --follow 每个提交只跟踪一条路径。Git 在首个文件名前插入换行，文件名本身的换行必须保留。
    const parts = (await git.run([...args,"--follow","--name-only",query.file.revision,"--",query.file.path])).split("\0");
    const rows = [];
    for (let i=0;i+7<parts.length;) {
      const c = commits(parts.slice(i,i+8).join("\0"))[0];
      i+=8;
      if (parts[i]?.startsWith("\n")) c.historicalPath=parts[i++].slice(1);
      rows.push(c);
    }
    return {rows:rows.slice(0,pageSize),more:rows.length>pageSize};
  }
  for (const author of query.authors ?? []) args.push("--author="+author);
  if (text) args.push("--grep="+text);
  args.push(...(query.branches?.length ? query.branches : ["--all"]), "--");
  const result = commits(await git.run(args));
  const page = result.slice(0,pageSize);
  // 至少四位十六进制字符才额外尝试用 Git 解析短提交号。
  if (!offset && /^[0-9a-f]{4,64}$/i.test(text)) {
    const hit = await commitById(git,text).catch(() => undefined);
    if (hit && query.authors?.length && !query.authors.includes(hit.author+" <"+hit.email+">"))
      return {rows:page,more:result.length>pageSize};
    if (hit && query.branches?.length) {
      const refs = await git.run(["for-each-ref","--contains="+hit.sha,"--format=%(refname)",...query.branches]);
      if (!refs.split("\n").some(ref => query.branches!.includes(ref))) return {rows:page,more:result.length>pageSize};
    }
    if (hit && !page.some(c => c.sha === hit.sha)) page.unshift(hit);
  }
  return { rows:page, more:result.length > pageSize };
}
export async function commitById(git: Git, id: string) {
  return commits(await git.run(["log","--no-show-signature","-1","-z","--format="+format,id,"--"]))[0];
}
