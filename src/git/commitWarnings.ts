import type { Git } from "./executor";
import { fullObjectId } from "./parse";

export type Warning = { path: string; reason: string };
export function sensitiveName(path: string) {
  const name = path.split("/").pop()!.toLowerCase();
  // 匹配本地环境配置、常见 SSH 私钥和私钥容器，不包含公钥与示例模板。
  return (
    name === ".env" ||
    (name.startsWith(".env.") &&
      ![".env.example", ".env.sample", ".env.template"].includes(name)) ||
    /^(?:id_(?:rsa|dsa|ed25519|ecdsa)|.+\.(?:key|p12|pfx|pem))$/.test(name)
  );
}
export function sensitiveAddition(patch: string) {
  // 仅检查新增行里的私钥头或明确的长令牌格式，不返回匹配到的内容。
  return /^\+(?!\+\+ ).*(?:-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|glpat-[A-Za-z0-9_-]{20,})/m.test(
    patch,
  );
}

// 树由提交代码构建，包含实际勾选的行。只读查询不写控制台，结果仅保留路径和风险分类。
export async function commitWarnings(
  git: Git,
  head: string,
  tree: string,
  drafts: ReadonlyMap<string, unknown>,
) {
  const warnings: Warning[] = [];
  try {
    const base =
      head || (await git.run(["hash-object", "-t", "tree", "--stdin"], { input: "" })).trim();
    if (!fullObjectId(base) || !fullObjectId(tree)) throw Error();
    const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", base, tree];
    const rows = (await git.run([...diff, "--raw", "--no-abbrev", "-z", "--"])).split("\0");
    const blobs: { id: string; path: string }[] = [];
    for (let i = 0; i + 1 < rows.length; i += 2) {
      const [, mode, , id, status] = rows[i].split(" ");
      const path = rows[i + 1];
      if (drafts.has(path)) warnings.push({ path, reason: "Unsaved edits excluded" });
      if (status === "D" || mode === "160000") continue;
      if (sensitiveName(path)) warnings.push({ path, reason: "Sensitive file name" });
      if (!fullObjectId(id)) throw Error();
      blobs.push({ id, path });
    }
    if (blobs.length) {
      const lengths = (
        await git.run(["cat-file", "--batch-check=%(objectsize)"], {
          input: blobs.map((b) => b.id + "\n").join(""),
        })
      )
        .trim()
        .split("\n");
      blobs.forEach((b, i) => {
        const size = Number(lengths[i]);
        if (!Number.isFinite(size)) throw Error();
        if (size >= 10 * 1024 * 1024)
          warnings.push({ path: b.path, reason: "Large file (10 MiB+)" });
      });
      const patch = await git.run([...diff, "--unified=0", "--no-color", "--"], {
        limit: 2 * 1024 * 1024,
      });
      if (sensitiveAddition(patch))
        warnings.unshift({ path: "", reason: "Possible private key or token" });
    }
  } catch {
    warnings.push({ path: "", reason: "Commit check incomplete" });
  }
  return warnings;
}
export class ReviewWarnings extends Error {}
