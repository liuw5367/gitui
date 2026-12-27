import {
  addedText,
  hasConflictMarkers,
  recoverBase,
  mergeSource,
  parseMergeText,
  mergePatch,
  type MergeSource,
  type Selection,
} from "./mergeBlocks";
import type { Git } from "./executor";
import type { Change } from "./parse";
import { pending, type Pending } from "./operation";
import { paths } from "./write";
import { contents } from "./snapshot";

export type Choice = "Accept Yours" | "Accept Theirs" | "Mark resolved";
type Version = { mode: string; oid: string; text?: string; message?: string };
export type Conflict = {
  merge?: MergeSource;
  workingText?: string;
  ancestor?: string;
  incoming?: string;
  file: Change;
  operation: Pending | null;
  stages: string;
  working: string;
  base?: Version;
  ours?: Version;
  theirs?: Version;
};

function stage(data: string, n: number): Version | undefined {
  for (const row of data.split("\0")) {
    const [mode, oid, number] = row.slice(0, row.indexOf("\t")).split(" ");
    if (number === String(n)) return { mode, oid };
  }
}

async function inspect(git: Git, file: Change): Promise<Conflict> {
  const [path] = paths([file]);
  const stages = await git.run(["ls-files", "-u", "-z", "--", path]);
  if (!stages || stages.split("\0").some((row) => row && row.slice(row.indexOf("\t") + 1) !== path))
    throw Error("Conflict changed. Refresh and retry.");
  const operation = await pending(git);
  const ours = stage(stages, 2),
    theirs = stage(stages, 3);
  // 只保存补丁头中的完整对象 ID 和模式，确认时重新读取，避免覆盖预览后的编辑。
  let header = "";
  await git.run(
    [
      "diff",
      ours ? "--ours" : "--theirs",
      "--no-ext-diff",
      "--no-textconv",
      "--full-index",
      "--binary",
      "--",
      path,
    ],
    {
      chunk: (text) => {
        if (header.length < 16384) header += text.slice(0, 16384 - header.length);
      },
    },
  );
  const working = header.split("\n--- ")[0].split("\nGIT binary patch")[0];
  if (working.length >= 16384) throw Error("Cannot verify working copy.");
  // Revert 的阶段 3 来自被还原提交的父版本。多个父版本时不能从 REVERT_HEAD 推断主线。
  let incoming = operation?.target;
  if (operation?.kind === "Revert") {
    const parents = (await git.run(["log", "-1", "--format=%P", operation.target, "--"]))
      .trim()
      .split(" ");
    incoming = parents.length === 1 && parents[0] ? parents[0] : undefined;
  }
  return { file, operation, stages, working, ours, theirs, incoming };
}

async function readWorking(git: Git, path: string) {
  const patch = await git.run(
    [
      "diff",
      "--no-index",
      "--no-color",
      "--no-textconv",
      "--no-ext-diff",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "--",
      "/dev/null",
      path,
    ],
    { limit: 2097152 },
  );
  if (!patch.includes("\nnew file mode 100")) return;
  return patch;
}

export async function conflictPreview(git: Git, file: Change) {
  const conflict = await inspect(git, file);
  for (const version of [conflict.ours, conflict.theirs]) {
    if (!version) continue;
    if (!version.mode.startsWith("100")) {
      version.message = "Special file";
      continue;
    }
    const size = Number(await git.run(["cat-file", "-s", version.oid]));
    if (size > 2097152) {
      version.message = "Large file · " + size + " B";
      continue;
    }
    const data = await contents(git, { ...file, object: version.oid });
    version.text = data.text;
    version.message = data.message;
  }
  if (
    file.path !== "-" &&
    conflict.ours?.mode.startsWith("100") &&
    conflict.theirs?.mode.startsWith("100")
  ) {
    const patch = await readWorking(git, file.path).catch(() => undefined);
    if (patch) {
      const data = addedText(patch);
      if (data) {
        conflict.merge = parseMergeText(data.text, data.pathHeader);
        if (!conflict.merge) conflict.workingText = data.text;
      } else {
        const header = patch.trimEnd().split("\n", 4);
        if (header.length === 3 && header[2].startsWith("index ")) conflict.workingText = "";
      }
    }
  }
  const base = stage(conflict.stages, 1);
  conflict.base = base;
  if (conflict.merge && base?.mode.startsWith("100")) {
    const data = await contents(git, { ...file, object: base.oid }).catch(() => undefined);
    if (data?.text !== undefined) {
      conflict.ancestor = data.text;
      recoverBase(conflict.merge, data.text, conflict.ours?.text, conflict.theirs?.text);
    }
  }
  return { conflict };
}

async function validateConflict(git: Git, preview: Conflict) {
  const current = await inspect(git, preview.file);
  const { operation, stages, working } = current;
  if (
    JSON.stringify(operation) !== JSON.stringify(preview.operation) ||
    stages !== preview.stages ||
    working !== preview.working
  )
    throw Error("Conflict changed. Refresh and retry.");
  return current;
}

export async function applyBlocks(git: Git, preview: Conflict, picks: Selection[], full?: string) {
  const { file } = await validateConflict(git, preview);
  const patch = await readWorking(git, file.path);
  const current = patch ? mergeSource(patch) : undefined;
  if (
    !current ||
    current.text !== preview.merge?.text ||
    current.pathHeader !== preview.merge.pathHeader
  )
    throw Error("Conflict changed. Refresh and retry.");
  const input = mergePatch(current, picks, full);
  const args = ["apply", "--whitespace=nowarn"];
  await git.run([...args, "--check"], { input });
  await git.run(args, { input });
  try {
    await git.run(["diff", "--check", "--", file.path]);
    await git.run(["add", "--", file.path]);
  } catch (error) {
    throw Error("Result written but not staged. Review the working file. " + String(error));
  }
}

export async function resolveFile(git: Git, preview: Conflict, action: Choice) {
  const current = await validateConflict(git, preview);
  const { operation, file } = current;
  if (action === "Mark resolved") {
    if (
      preview.merge ||
      (preview.workingText !== undefined && hasConflictMarkers(preview.workingText))
    )
      throw Error("Remove conflict markers first.");
    await git.run(["diff", "--check", "--", file.path]);
    await git.run(["add", "--", file.path]);
    return;
  }
  if (!operation || [current.ours, current.theirs].some((v) => v && !v.mode.startsWith("100")))
    throw Error("Resolve this file manually.");
  const ours = action === "Accept Yours";
  const source = ours ? operation.head : current.incoming;
  if (!source) throw Error("Resolve this file manually.");
  const version = ours ? current.ours : current.theirs;
  // 改名或目录冲突时提交树可能与索引阶段不对应，禁止还原错误路径。
  const entry = await git.run(["ls-tree", "-z", source, "--", file.path]);
  if (entry !== (version ? version.mode + " blob " + version.oid + "\t" + file.path + "\0" : ""))
    throw Error("Version does not match this path. Resolve manually.");
  if (!version) {
    await git.run(["rm", "--", file.path]);
    return;
  }
  await git.run(["restore", "--source=" + source, "--staged", "--worktree", "--", file.path]);
}
