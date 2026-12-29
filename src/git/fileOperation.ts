import { windows } from "../platform";
import { checkWindowsName } from "../windows";
import type { Git } from "./executor";
export type Operation = "Rename…" | "Duplicate…" | "Move to Trash…" | "New File…" | "New Folder…";
export type FileRequest = { stamp?: string; action: Operation; path: string; folder: boolean };
export function checkName(name: string) {
  if (windows) checkWindowsName(name);
  if (
    !name.trim() ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes(":") ||
    name.includes("\0") ||
    name.includes("\uFFFD") ||
    name.trim().toLowerCase() === ".git"
  )
    throw Error("Invalid file name");
}
export function destination(req: FileRequest, name: string) {
  const create = req.action.startsWith("New ");
  if (!create && !req.path) throw Error("Invalid path");
  if (req.path) for (const part of req.path.split("/")) checkName(part);
  if (req.action === "Move to Trash…") return "";
  checkName(name);
  const prefix = create
    ? req.path
      ? req.path + "/"
      : ""
    : req.path.slice(0, req.path.lastIndexOf("/") + 1);
  return prefix + name;
}
export function within(path: string, root: string) {
  return path === root || path.startsWith(root + "/");
}

// 固定脚本只处理独立参数，不跟随链接，不覆盖同名文件，移入废纸篓失败时禁止改用永久删除。
export const fileScript = `
ObjC.import("Foundation");
function run(args){
 const [root,path,to,action,kind]=args, fm=$.NSFileManager.defaultManager;
 const file=root+"/"+path,dest=root+"/"+to;
 function type(name){
 const a=fm.attributesOfItemAtPathError(name,null);
 return a && !a.isNil()?ObjC.unwrap(a.objectForKey("NSFileType")):"";
 }
 let parent=root;
 for(const part of path?path.split("/"):[]){
 parent+="/"+part;
 const k=type(parent);
 if(k==="NSFileTypeDirectory"){
 if(type(parent+"/.git"))throw Error("Nested repository");
 }else if(parent!==file||k!=="NSFileTypeRegular")throw Error("Missing file or unsupported link");
 }
 if(path && (type(file)==="NSFileTypeDirectory")!==(kind==="folder"))throw Error("File type changed");
 // 弹窗确认期间文件可能已被替换，路径相同也不能继续操作。
 if(action!=="folders"){
 const attrs=fm.attributesOfItemAtPathError(file,null);
 const stamp=["NSFileSystemNumber","NSFileSystemFileNumber","NSFileSize"].map(k=>ObjC.unwrap(attrs.objectForKey(k).description)).join(":")+":"+Number(attrs.objectForKey("NSFileModificationDate").timeIntervalSince1970);
 if(action==="inspect")return stamp;
 if(!args[5]||stamp!==args[5])throw Error("File changed on disk. Try again.");
 }
 if(action==="folders"){
 const names=ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError(file,null));
 return JSON.stringify(names.filter(n=>n.toLowerCase()!==".git"&&type(file+"/"+n)==="NSFileTypeDirectory"&&!type(file+"/"+n+"/.git")));
 }
 const error=Ref();
 let ok=false;
 if(action==="Move to Trash…")ok=fm.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(file),Ref(),error);
 else{
 const existing=type(dest);
 if(existing && !(action==="Rename…"&&path!==to&&path.toLowerCase()===to.toLowerCase()&&
 !ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError($(file).stringByDeletingLastPathComponent,null)).includes(ObjC.unwrap($(dest).lastPathComponent))))throw Error("File already exists");
 if(action==="Rename…")ok=fm.moveItemAtPathToPathError(file,dest,error);
 if(action==="Duplicate…")ok=fm.copyItemAtPathToPathError(file,dest,error);
 if(action==="New Folder…")ok=fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dest,false,$.NSDictionary.dictionary,error);
 if(action==="New File…")ok=$.NSData.data.writeToFileOptionsError(dest,8,error);
 }
 if(!ok)throw Error("File operation failed");
}
`;
export async function perform(git: Git, request: FileRequest, name: string) {
  const to = destination(request, name);
  const { path, action, folder } = request;
  if (path && !action.startsWith("New ")) {
    const rows = await git.run(["ls-files", "--stage", "-z", "--", path]);
    for (const row of rows.split("\0")) {
      if (!row) continue;
      const header = row.slice(0, row.indexOf("\t"));
      if (header.startsWith("160000 ") || !header.endsWith(" 0"))
        throw Error("Submodule or unresolved conflict");
    }
  }
  if (!request.stamp) throw Error("File state unavailable");
  await git.changeFile(path, to, action, folder, request.stamp);
  return to;
}
