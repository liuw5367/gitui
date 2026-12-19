import { changes } from "./changes";
import type { Git } from "./executor";
import type { Change } from "./parse";

export function paths(files: Change[]) {
  const names = new Set<string>();
  for (const f of files) {
    if (f.status === "R" && f.oldPath) names.add(f.oldPath);
    names.add(f.path);
  }
  for (const name of names) if (!name || name.includes("\uFFFD") || name.startsWith("/") ||
    name.includes("\0") || name.split("/").some(part => !part || part === ".." || part === "."))
    throw Error("Unsupported Git path");
  return [...names];
}

export function validate(all: Change[], files: Change[]) {
  if (all.some(f => f.source === "conflict")) throw Error("Resolve conflicts first");
  const current = new Map(all.map(f => [f.source+":"+f.path,f]));
  for (const f of files) {
    const now = current.get(f.source+":"+f.path);
    if (!now || now.status !== f.status || now.oldPath !== f.oldPath || f.source === "commit")
      throw Error("Changes have moved. Refresh and select again.");
  }
  return paths(files);
}

export function selection(all: Change[], files: Change[]) {
  const names = validate(all,files);
  const selected = new Set(files.map(f => f.source+":"+f.path));
  // 仅当完整暂存区都已勾选，才允许直接提交索引，保留同路径工作区改动。
  const staged = all.filter(f => f.source === "index");
  if (files.length && files.every(f => f.source === "index") && files.length === staged.length &&
    staged.every(f => selected.has("index:"+f.path))) return {index:true,names};
  const touched = new Set(names);
  for (const f of all) {
    if ((touched.has(f.path) || (f.oldPath && touched.has(f.oldPath))) && !selected.has(f.source+":"+f.path))
      throw Error("Partial file: select both rows or the full Staged group");
  }
  return {index:false,names};
}

export async function commit(git: Git, files: Change[], message: string, amend = "", skip = false) {
  if (!message.trim() || (!files.length && !amend)) throw Error("Check files and enter a message");
  if (amend && (await git.run(["rev-parse","HEAD"])).trim() !== amend)
    throw Error("HEAD changed. Toggle Amend again.");
  const plan = selection(await changes(git),files);
  const fresh = paths(files.filter(f => f.source === "untracked"));
  // --only 跳过未选择的暂存项。新文件先标为 intent-to-add，失败仅撤回本次标记。
  if (fresh.length) await git.run(["add","-N","--",...fresh]);
  try {
    await git.run(["commit","-F","-",...(amend ? ["--amend"] : []),...(skip ? ["--no-verify"] : []),...(plan.index ? [] : ["--only","--",...plan.names])],
      {input:message,timeout:120000});
  } catch (error) {
    if (fresh.length) {
      const pending = await changes(git);
      const undo = fresh.filter(name => pending.some(f => f.path === name && f.source === "work" && f.status === "A"));
      if (undo.length) await git.run(["reset","-q","--",...undo]);
    }
    throw error;
  }
}
