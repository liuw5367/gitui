import { previewLimit } from "./previewLimit";
import type { Change, Commit } from "./parse";
import type { Git } from "./executor";

// ls-tree 的文件名可以含制表符和换行。只切分首个制表符，以 NUL 结束一条记录。
export function treeEntries(data:string, revision:Commit) {
  const files:Change[] = [];
  for (const line of data.split("\0")) {
    if (!line) continue;
    const split = line.indexOf("\t");
    const [mode,kind,object] = line.slice(0,split).split(" ");
    if (split<0 || !object) throw Error("Invalid tree entry");
    files.push({path:line.slice(split+1),source:"commit",status:"",revision,object,mode,submodule:kind==="commit"});
  }
  return files;
}

export async function snapshot(git:Git, revision:Commit) {
  const files:Change[] = [];
  let tail = "";
  await git.run(["ls-tree","-rz","--full-tree",revision.sha],{chunk:text => {
    const data = tail+text;
    const end = data.lastIndexOf("\0")+1;
    tail = data.slice(end);
    for (const f of treeEntries(data.slice(0,end),revision)) files.push(f);
  }});
  if (tail) throw Error("Incomplete tree");
  return {files,body:""};
}

export async function contents(git:Git, file:Change) {
  if (file.submodule) return {message:"Submodule · "+file.object};
  const text = await git.run(["cat-file","blob",file.object!],{limit:2*1024*1024});
  if (file.mode==="120000") return {text,info:"Symbolic link · target"};
  if (text.includes("\0")) return {message:"Binary file"};
  if (text.includes("\uFFFD")) return {message:"Non-UTF-8 content · preview unavailable"};
  const message=previewLimit(text);
  if (message) return {message};
  return text ? {text} : {message:"Empty file"};
}
