import type { Git } from "./executor";
import type { Change } from "./parse";
import { pending, type Pending } from "./operation";
import { paths } from "./write";
import { contents } from "./snapshot";

export type Choice="Accept Yours"|"Accept Theirs"|"Mark resolved";
type Version={mode:string; oid:string; text?:string; message?:string};
export type Conflict={file:Change; operation:Pending|null; stages:string; working:string; ours?:Version; theirs?:Version};

function stage(data:string,n:number):Version|undefined {
  for (const row of data.split("\0")) {
    const [mode,oid,number]=row.slice(0,row.indexOf("\t")).split(" ");
    if (number===String(n)) return {mode,oid};
  }
}

async function inspect(git:Git,file:Change):Promise<Conflict> {
  const [path]=paths([file]);
  const stages=await git.run(["ls-files","-u","-z","--",path]);
  if (!stages || stages.split("\0").some(row=>row && row.slice(row.indexOf("\t")+1)!==path))
    throw Error("Conflict changed. Refresh and retry.");
  const operation=await pending(git);
  const ours=stage(stages,2), theirs=stage(stages,3);
  // 只保存补丁头中的完整对象 ID 和模式，确认时重新读取，避免覆盖预览后的编辑。
  let header="";
  await git.run(["diff",ours?"--ours":"--theirs","--no-ext-diff","--no-textconv","--full-index","--binary","--",path],
    {chunk:text=>{ if (header.length<16384) header+=text.slice(0,16384-header.length); }});
  const working=header.split("\n--- ")[0].split("\nGIT binary patch")[0];
  if (working.length>=16384) throw Error("Cannot verify working copy.");
  return {file,operation,stages,working,ours,theirs};
}

export async function conflictPreview(git:Git,file:Change) {
  const conflict=await inspect(git,file);
  for (const version of [conflict.ours,conflict.theirs]) {
    if (!version) continue;
    if (!version.mode.startsWith("100")) { version.message="Special file"; continue; }
    const size=Number(await git.run(["cat-file","-s",version.oid]));
    if (size>2097152) { version.message="Large file · "+size+" B"; continue; }
    const data=await contents(git,{...file,object:version.oid});
    version.text=data.text;
    version.message=data.message;
  }
  return {conflict};
}

export async function resolveFile(git:Git,preview:Conflict,action:Choice) {
  const current=await inspect(git,preview.file);
  const {operation,stages,working,file}=current;
  if (JSON.stringify(operation)!==JSON.stringify(preview.operation) || stages!==preview.stages || working!==preview.working)
    throw Error("Conflict changed. Refresh and retry.");
  if (action==="Mark resolved") {
    await git.run(["diff","--check","--",file.path]);
    await git.run(["add","--",file.path]);
    return;
  }
  if (!operation || [current.ours,current.theirs].some(v=>v && !v.mode.startsWith("100")))
    throw Error("Resolve this file manually.");
  const ours=action==="Accept Yours";
  const source=ours?operation.head:operation.target;
  const version=ours?current.ours:current.theirs;
  // 改名或目录冲突时提交树可能与索引阶段不对应，禁止还原错误路径。
  const entry=await git.run(["ls-tree","-z",source,"--",file.path]);
  if (entry!==(version?version.mode+" blob "+version.oid+"\t"+file.path+"\0":""))
    throw Error("Version does not match this path. Resolve manually.");
  if (!version) {
    await git.run(["rm","--",file.path]);
    return;
  }
  await git.run(["restore","--source="+source,"--staged","--worktree","--",file.path]);
}
