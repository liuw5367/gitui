import { readPreview } from "./previewLimit";
import type { Change, Commit } from "./parse";
import type { Git } from "./executor";

// ls-tree 的文件名可以含制表符和换行。只切分首个制表符，以 NUL 结束一条记录。
export function treeEntries(data: string, revision: Commit) {
  const files: Change[] = [];
  for (const line of data.split("\0")) {
    if (!line) continue;
    const split = line.indexOf("\t");
    const [mode, kind, object] = line.slice(0, split).split(" ");
    if (split < 0 || !object) throw Error("Invalid tree entry");
    files.push({
      path: line.slice(split + 1),
      source: "commit",
      status: "",
      revision,
      object,
      mode,
      submodule: kind === "commit",
    });
  }
  return files;
}

export async function snapshot(git: Git, revision: Commit) {
  const files: Change[] = [];
  let tail = "";
  await git.run(["ls-tree", "-rz", "--full-tree", revision.sha], {
    chunk: (text) => {
      const data = tail + text;
      const end = data.lastIndexOf("\0") + 1;
      tail = data.slice(end);
      for (const f of treeEntries(data.slice(0, end), revision)) files.push(f);
    },
  });
  if (tail) throw Error("Incomplete tree");
  const body = await git.run(
    ["log", "-1", "--no-show-signature", "--format=%b", revision.sha, "--"],
    { limit: 1024 * 1024 },
  );
  return { files, body: body.trimEnd() };
}

export async function contents(git: Git, file: Change) {
  if (file.submodule) return { message: "Submodule · " + file.object };
  const result = await readPreview(git, ["cat-file", "blob", file.object!]);
  if (result.text === undefined) return { message: result.message };
  const text = result.text;
  if (file.mode === "120000") return { text, info: "Symbolic link · target" };
  if (text.includes("\uFFFD")) return { message: "Non-UTF-8 content · preview unavailable" };
  return text ? { text } : { message: "Empty file" };
}
