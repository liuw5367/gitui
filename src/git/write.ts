import { t } from "../settings/i18n";
import { perform } from "./fileOperation";
import { absoluteFolder } from "../platform";
import {
  checkTree,
  checkState,
  commitState,
  scope,
  type CommitPlan,
  type ReviewedCommit,
} from "./commitScope";

import { commitParts } from "./commitParts";
import { changes, diffFlags, workingChanges } from "./changes";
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

// 不传入写入请求时只准备预览，同一份计划决定两条路径使用的索引和文件。
export async function commit(
  git: Git,
  plan: CommitPlan,
  write?: {
    message: string;
    skip: boolean;
    reviewed: ReviewedCommit | null;
    inspectTree?: (tree: string) => Promise<void>;
    onCommit?: () => void;
  },
) {
  const { files, state, amend, parts, independent } = plan;
  if (write?.reviewed) checkState(write.reviewed.state, state);
  const message = write?.message ?? null;
  const expectedTree = write?.reviewed?.tree;
  checkState(state, await commitState(git));
  if ((message !== null && !message.trim()) || (!files.length && !amend))
    throw Error("Check files and enter a message");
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
    ...(write?.skip ? ["--no-verify"] : []),
  ];
  if (independent || parts.size) {
    if (independent && files.some((f) => f.netRecreated))
      throw Error("Use Staging mode for a deleted and recreated file.");
    validate(independent ? await workingChanges(git, all) : all, files);
    return commitParts(
      git,
      all,
      plan,
      write
        ? {
            args,
            message: write.message,
            expectedTree,
            inspectTree: write.inspectTree,
            onCommit: write.onCommit,
          }
        : undefined,
    );
  }
  const selected = selection(all, files);
  // Staging 始终提交整个真实索引。仅修改消息且没有暂存项时也走同一条路径。
  if (!selected.index && (files.length || all.some((f) => f.source === "index")))
    throw Error("Review the staged files again.");
  const tree = write ? (await git.run(["write-tree"])).trim() : await git.previewIndexTree();
  await write?.inspectTree?.(tree);
  checkState(state, await commitState(git));
  checkTree(expectedTree, tree);
  if (message === null) return scope(git, state.head, tree, all, files, parts);
  write?.onCommit?.();
  await git.run(args, { input: message, timeout: 120000 });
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
  const url = await git.run(["remote", "get-url", "--push", "--all", remote]);
  return { branch, remote, to, url };
}

export type PendingPush = { target: Awaited<ReturnType<typeof upstream>>; sha: string };
export async function push(git: Git, { target, sha }: PendingPush) {
  const current = await upstream(git);
  if (
    current.branch !== target.branch ||
    current.remote !== target.remote ||
    current.url !== target.url ||
    current.to !== target.to
  )
    throw Error("Upstream changed. Push cancelled.");
  if ((await git.run(["rev-parse", "HEAD"])).trim() !== sha)
    throw Error("HEAD changed. Push cancelled.");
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

export function canRollback(file: Change) {
  return (
    !file.submodule &&
    ((file.source === "work" && ["M", "D", "T"].includes(file.status)) ||
      (file.source === "index" && ["A", "M", "D", "R", "T"].includes(file.status)))
  );
}

// 只核对选中路径（含重命名前的路径）。完整对象 ID 也能区分状态相同的二进制修改。
// 读取失败或超出限制时停止，不能退化为仅比较状态字母。
export async function discardSnapshot(git: Git, files: Change[]) {
  const names = paths(files);
  if (!names.length) throw Error("Check files first");
  const index = await git.run(["ls-files", "--stage", "-z", "--", ...names]);
  const staged = await git.run([
    "diff",
    "--cached",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "--no-ext-diff",
    "-z",
    "--",
    ...names,
  ]);
  const disk = await git.run([
    "diff",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--full-index",
    "--unified=0",
    "--",
    ...names,
  ]);
  return { index, staged, disk };
}
type Snapshot = Awaited<ReturnType<typeof discardSnapshot>>;
export async function changeFiles(
  git: Git,
  files: Change[],
  action: string,
  directory?: string,
  expected?: Snapshot,
) {
  if (!files.length) throw Error("Check files first");
  if (
    (action === "Move to Trash" || action === "Reset" || action === "Discard Changes") &&
    (await pending(git))
  )
    throw Error("Finish the current Git operation first.");
  const current = await changes(git);
  const net = files.some((f) => f.baseline);
  const names = validate(net ? await workingChanges(git, current) : current, files);
  if (action === "Discard Changes") {
    if (!expected) throw Error("Confirm discard first.");
    const actual = await discardSnapshot(git, files);
    if (
      actual.index !== expected.index ||
      actual.staged !== expected.staged ||
      actual.disk !== expected.disk
    )
      throw Error(t("File contents changed. Review and confirm again."));
  }
  if (net && action === "Discard Changes") {
    if (!files.every(canRollback)) throw Error("Action unavailable for these files");
    if (
      current.some(
        (f) =>
          f.source === "index" &&
          names.some((name) =>
            [f.path, f.oldPath].some(
              (path) =>
                path &&
                (name === path || name.startsWith(path + "/") || path.startsWith(name + "/")),
            ),
          ),
      )
    )
      throw Error(
        "Selected changes overlap externally staged changes. Use Staging mode or unstage them first.",
      );
    return git.run(["restore", "--source=HEAD", "--worktree", "--", ...names]);
  }
  if (action === "Discard Changes") {
    if (!files.every(canRollback)) throw Error("Action unavailable for these files");
    const staged = files.filter((f) => f.source === "index");
    const working = files.filter((f) => f.source === "work");
    const selected = new Set(working.map((f) => f.path));
    const ordinary: Change[] = [],
      mixed: Change[] = [];
    const unsafe = "Cannot safely roll back staged changes with unstaged changes in the same file.";
    if (staged.length) await git.run(["rev-parse", "--verify", "HEAD"]);
    for (const f of staged) {
      const names = paths([f]);
      const touches = (path: string) =>
        names.some(
          (name) => path === name || path.startsWith(name + "/") || name.startsWith(path + "/"),
        );
      const overlap = current.filter(
        (row) =>
          row.source !== "index" && (touches(row.path) || (row.oldPath && touches(row.oldPath))),
      );
      if (
        !overlap.length ||
        overlap.every((row) => row.source === "work" && selected.has(row.path))
      )
        ordinary.push(f);
      else if (
        f.status === "M" &&
        overlap.every((row) => row.source === "work" && row.status === "M" && row.path === f.path)
      )
        mixed.push(f);
      else throw Error(unsafe);
    }
    // 先检查反向暂存补丁能否同时应用到工作树和索引。上下文交叠时不写入任何文件。
    const reverse = ["apply", "--reverse", "--whitespace=nowarn"];
    let patch = "";
    if (mixed.length) {
      patch = await git.run([
        "diff",
        "--cached",
        ...diffFlags,
        "--binary",
        "--full-index",
        "--",
        ...paths(mixed),
      ]);
      if (!patch || patch.includes("\uFFFD")) throw Error("Cannot safely decode staged changes");
      try {
        await git.run([...reverse, "--check"], { input: patch });
        await git.run([...reverse, "--cached", "--check"], { input: patch });
      } catch {
        throw Error(unsafe);
      }
    }
    if (patch) {
      await git.run(reverse, { input: patch });
      await git.run([...reverse, "--cached"], { input: patch });
    }
    const restored = new Set(paths(ordinary));
    if (ordinary.length)
      await git.run(["restore", "--source=HEAD", "--staged", "--worktree", "--", ...restored]);
    const remaining = working.filter((f) => !restored.has(f.path));
    if (remaining.length) return git.run(["restore", "--worktree", "--", ...paths(remaining)]);
    return "";
  }
  if (
    action === "Move to Trash" &&
    absoluteFolder(git.path) &&
    files.every(
      (f) =>
        f.source === "untracked" &&
        !f.path.split("/").some((part) => part.toLowerCase() === ".git"),
    )
  ) {
    const failed: string[] = [];
    for (const path of names) {
      try {
        const stamp = await git.fileStamp(path, false);
        await perform(git, { path, folder: false, action: "Move to Trash…", stamp }, "");
      } catch (error) {
        failed.push(path + " · " + String(error));
      }
    }
    if (failed.length) throw Error(failed.join("\n"));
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
    if (directory) {
      if (!directory.endsWith("/") || !names.every((name) => name.startsWith(directory)))
        throw Error("Invalid ignore directory");
      const tracked = await git.run(["ls-files", "-z", "--", directory]);
      if (tracked || current.some((f) => f.source !== "untracked" && f.path.startsWith(directory)))
        throw Error("Cannot ignore a directory with tracked files.");
    }
    // 使用 Git 自己的补丁检查和路径保护，只写工作树根目录的 .gitignore。
    const rules = (directory ? [directory] : names).map(ignoreRule);
    const lines = rules.map((rule) => "+" + rule + "\n").join("");
    const patch = "@@ -0,0 +1," + rules.length + " @@\n" + lines;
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
