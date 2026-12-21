import { run } from "process";
import type { Git } from "./executor";
import type { Change } from "./parse";
import { diff } from "./diff";
import { parsePatch, selectedPatch } from "./partial";

export type Part = {
  preview: string;
  context: number;
  ids: Set<number>;
  hunks: Set<number>;
  total: number;
};
const key = (f: Change) => f.source + ":" + f.path;

export async function commitParts(
  git: Git,
  all: Change[],
  files: Change[],
  parts: Map<string, Part>,
  args: string[],
  message: string,
  amend: string,
) {
  const work = files.filter((f) => f.source !== "index");
  const staged = files.filter((f) => f.source === "index");
  const fullIndex = staged.filter((f) => !parts.has(key(f)));
  const included = new Set(files.map(key));
  for (const id of parts.keys())
    if (!included.has(id)) throw Error("Selection changed. Check files again.");
  // 工作区补丁以当前索引为基线。不要将它直接套到缺少基线的 HEAD。
  for (const f of work) {
    const base = all.find(
      (s) => s.source === "index" && (s.path === f.path || s.oldPath === f.path),
    );
    if (base && (!fullIndex.some((s) => s.path === base.path) || base.oldPath))
      throw Error("Include the complete staged version first: " + f.path);
  }
  const head = async () => (await git.run(["rev-parse", "--verify", "HEAD"])).trim();
  const tree = async () => (await git.run(["write-tree"])).trim();
  const before = await head(),
    original = await tree();
  if (amend && before !== amend) throw Error("HEAD changed. Toggle Amend again.");
  const root = (await git.run(["rev-parse", "--absolute-git-dir"])).slice(0, -1);
  if (!root.startsWith("/") || root.includes("\uFFFD")) throw Error("Unsupported Git directory");
  const indexFile =
    root + "/gitui-partial-" + Date.now() + "-" + Math.random().toString(36).slice(2);
  const temp = (command: string[], input?: string) =>
    git.run(command, { indexFile, input, timeout: 120000 });
  try {
    await temp(["read-tree", before]);
    // 完整暂存项从索引树复制，不能用磁盘内容覆盖同路径的未暂存修改。
    if (fullIndex.length)
      await temp([
        "reset",
        "-q",
        original,
        "--",
        ...fullIndex.flatMap((f) =>
          f.oldPath && f.status === "R" ? [f.oldPath, f.path] : [f.path],
        ),
      ]);
    const whole = work.filter((f) => !parts.has(key(f)));
    if (whole.length) await temp(["add", "-A", "--", ...whole.map((f) => f.path)]);
    for (const f of [...staged, ...work]) {
      const part = parts.get(key(f));
      if (!part) continue;
      if (f.status !== "M" || (await diff(git, f, null, part.context)).patch !== part.preview)
        throw Error("File changed. Select changes again: " + f.path);
      const input = selectedPatch(parsePatch(part.preview), part.ids, false);
      await temp(["apply", "--cached", "--whitespace=nowarn"], input);
    }
    if ((await head()) !== before || (await tree()) !== original)
      throw Error("HEAD or index changed. Refresh and select again.");
    await temp(args, message);
    // 只有工作区来源需要推进真实索引。部分暂存项保留原索引，剩余差异自然留在 Staged。
    if (work.length) {
      try {
        if ((await tree()) !== original) throw Error("Index changed externally");
        await git.run(["reset", "-q", "HEAD", "--", ...work.map((f) => f.path)]);
      } catch (error) {
        throw Error("Committed locally. Check the index before continuing: " + String(error));
      }
    }
  } finally {
    await run("/bin/rm", ["-f", "--", indexFile, indexFile + ".lock"], { timeoutMs: 10000 });
  }
}
