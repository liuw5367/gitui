import { run } from "process";
import { commitParts, type Part } from "./commitParts";
import { changes } from "./changes";
import { pending } from "./operation";
import { GitFailure, type Git } from "./executor";
import type { Change } from "./parse";

export function paths(files: Change[]) {
  const names = new Set<string>();
  for (const f of files) {
    if (f.status === "R" && f.oldPath) names.add(f.oldPath);
    names.add(f.path);
  }
  for (const name of names)
    if (
      !name ||
      name.includes("\uFFFD") ||
      name.startsWith("/") ||
      name.includes("\0") ||
      name.split("/").some((part) => !part || part === ".." || part === ".")
    )
      throw Error("Unsupported Git path");
  return [...names];
}

export function validate(all: Change[], files: Change[]) {
  if (all.some((f) => f.source === "conflict")) throw Error("Resolve conflicts first");
  const current = new Map(all.map((f) => [f.source + ":" + f.path, f]));
  for (const f of files) {
    const now = current.get(f.source + ":" + f.path);
    if (!now || now.status !== f.status || now.oldPath !== f.oldPath || f.source === "commit")
      throw Error("Changes have moved. Refresh and select again.");
  }
  return paths(files);
}

export function selection(all: Change[], files: Change[]) {
  const names = validate(all, files);
  const selected = new Set(files.map((f) => f.source + ":" + f.path));
  // 仅当完整暂存区都已勾选，才允许直接提交索引，保留同路径工作区改动。
  const staged = all.filter((f) => f.source === "index");
  if (
    files.length &&
    files.every((f) => f.source === "index") &&
    files.length === staged.length &&
    staged.every((f) => selected.has("index:" + f.path))
  )
    return { index: true, names };
  const touched = new Set(names);
  for (const f of all) {
    if (
      (touched.has(f.path) || (f.oldPath && touched.has(f.oldPath))) &&
      !selected.has(f.source + ":" + f.path)
    )
      throw Error("Partial file: select both rows or the full Staged group");
  }
  return { index: false, names };
}

export async function commit(
  git: Git,
  files: Change[],
  message: string,
  amend = "",
  skip = false,
  parts = new Map<string, Part>(),
) {
  if (!message.trim() || (!files.length && !amend)) throw Error("Check files and enter a message");
  if (amend && (await git.run(["rev-parse", "HEAD"])).trim() !== amend)
    throw Error("HEAD changed. Toggle Amend again.");
  // Git 在合并或拣选中会把普通提交解释为继续操作，不能复用这里的提交按钮。
  const operation = await pending(git);
  if (operation) throw Error("Finish the current " + operation.kind + " first");
  for (const ref of ["REVERT_HEAD"]) {
    try {
      await git.run(["rev-parse", "--quiet", "--verify", ref]);
    } catch (e) {
      if (e instanceof GitFailure && e.code === 1) continue;
      throw e;
    }
    throw Error("Finish the current Git operation first: " + ref);
  }
  const all = await changes(git);
  const args = [
    "commit",
    "-F",
    "-",
    ...(amend ? ["--amend"] : []),
    ...(skip ? ["--no-verify"] : []),
  ];
  if (parts.size) {
    validate(all, files);
    return commitParts(git, all, files, parts, args, message, amend);
  }
  const plan = selection(all, files);
  const fresh = paths(files.filter((f) => f.source === "untracked"));
  // --only 跳过未选择的暂存项。新文件先标为 intent-to-add，失败仅撤回本次标记。
  if (fresh.length) await git.run(["add", "-N", "--", ...fresh]);
  try {
    await git.run([...args, ...(plan.index ? [] : ["--only", "--", ...plan.names])], {
      input: message,
      timeout: 120000,
    });
  } catch (error) {
    if (fresh.length) {
      const pending = await changes(git);
      const undo = fresh.filter((name) =>
        pending.some((f) => f.path === name && f.source === "work" && f.status === "A"),
      );
      if (undo.length) await git.run(["reset", "-q", "--", ...undo]);
    }
    throw error;
  }
}

// 只向当前分支显式配置的上游推送一个引用。避免 push.default 或 remote.push 带上其他分支。
export async function upstream(git: Git) {
  const branch = (await git.run(["symbolic-ref", "-q", "HEAD"])).trim();
  const data = await git.run([
    "for-each-ref",
    "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)",
    branch,
  ]);
  const [ref, remote, to] = data.trim().split("\0");
  if (ref !== branch || !remote || remote === "." || !to?.startsWith("refs/heads/"))
    throw Error("Configure an upstream branch before Commit & Push");
  return { branch, remote, to };
}

export async function push(git: Git, target: Awaited<ReturnType<typeof upstream>>) {
  const current = await upstream(git);
  if (
    current.branch !== target.branch ||
    current.remote !== target.remote ||
    current.to !== target.to
  )
    throw Error("Upstream changed. Push cancelled.");
  const sha = (await git.run(["rev-parse", "HEAD"])).trim();
  await git.run(
    [
      "push",
      "--no-follow-tags",
      "--recurse-submodules=no",
      "--",
      target.remote,
      sha + ":" + target.to,
    ],
    { timeout: 120000 },
  );
}

export function ignoreRule(path: string) {
  if (path.includes("\n") || path.includes("\r") || path === ".gitignore")
    throw Error("Cannot safely ignore this path");
  return "/" + [...path].map((c) => ("\\*?[] ".includes(c) ? "\\" + c : c)).join("");
}

export async function changeFiles(git: Git, files: Change[], action: string) {
  if (!files.length) throw Error("Check files first");
  if ((action === "Delete" || action === "Reset") && (await pending(git)))
    throw Error("Finish the current Git operation first.");
  const names = validate(await changes(git), files);
  if (
    action === "Delete" &&
    git.path.startsWith("/") &&
    files.every(
      (f) =>
        f.source === "untracked" &&
        !f.path.split("/").some((part) => part.toLowerCase() === ".git"),
    )
  ) {
    // 不加递归选项，因此即使目标在确认后变成目录，也不会删除其内容。
    const result = await run("/bin/rm", ["--", ...names.map((name) => git.path + "/" + name)], {
      timeoutMs: 10000,
    });
    if (result.code !== 0) throw Error(result.stderr || "Could not delete untracked files");
    return;
  }
  if (action === "Stage" && files.every((f) => f.source === "work" || f.source === "untracked"))
    return git.run(["add", "--", ...names]);
  if (action === "Unstage" && files.every((f) => f.source === "index"))
    return git.run(["reset", "-q", "--", ...names]);
  if (
    (action === "Discard" || action === "Reset") &&
    files.every((f) => f.source === "work" && ["M", "D", "T"].includes(f.status))
  )
    return git.run(["restore", "--worktree", "--", ...names]);
  if (action === "Ignore" && files.every((f) => f.source === "untracked")) {
    // 使用 Git 自己的补丁检查和路径保护，只写工作树根目录的 .gitignore。
    const lines = names.map((name) => "+" + ignoreRule(name) + "\n").join("");
    const patch = "@@ -0,0 +1," + names.length + " @@\n" + lines;
    const existing = "--- a/.gitignore\n+++ b/.gitignore\n" + patch;
    const create = "--- /dev/null\n+++ b/.gitignore\n" + patch;
    const args = ["apply", "--unidiff-zero", "--whitespace=nowarn"];
    let input = existing;
    try {
      await git.run([...args, "--check"], { input });
    } catch {
      input = create;
    }
    await git.run(args, { input });
    return "";
  }
  throw Error("Action unavailable for these files");
}
