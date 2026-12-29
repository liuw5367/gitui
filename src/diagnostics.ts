import { reason } from "./git/errors";
import { configFolder as folder } from "./settings/storage";
import { arch, platform } from "os";
import { exists, mkdir, readFile, stat, writeFile } from "fs/promises";
import config from "../nsh.json";
import { windows } from "./platform";

type Event =
  | "startup"
  | "settings.ready"
  | "workspace.ready"
  | "history.ready"
  | "settings.failed"
  | "repository.open"
  | "repository.ready"
  | "repository.failed"
  | "reveal.dispatched"
  | "reveal.failed"
  | "window.closing"
  | "window.closed"
  | "window.opened"
  | "git.exit"
  | "write.start"
  | "write.done"
  | "write.failed"
  | "read.slow"
  | "read.failed"
  | "unsupported";
const commands = new Set(
  "git --version worktree submodule rev-parse status diff diff-tree show log rev-list merge-base symbolic-ref for-each-ref ls-tree ls-files cat-file blame config remote ls-remote fetch push pull commit add reset restore switch checkout branch tag stash merge rebase cherry-pick revert apply write-tree read-tree hash-object image template folders export".split(
    " ",
  ),
);
export { reason };
const readKinds = new Set([
  "Changes",
  "Statistics",
  "History",
  "History count",
  "Branches",
  "Details",
  "Working files",
  "Diff",
  "Staging Diff",
  "Other Diff",
  "Document",
  "Editor picture",
  "Editor blame",
  "Version",
]);
type Info = {
  task?: string;
  operation?: string;
  code?: number | null;
  ms?: number;
  error?: unknown;
};
export function entry(event: Event, info: Info = {}) {
  return (
    JSON.stringify({
      time: new Date().toISOString(),
      event,
      ...(event === "startup"
        ? { version: config.version, build: config.build, os: platform(), arch: arch() }
        : {}),
      operation: info.operation
        ? commands.has(info.operation)
          ? info.operation
          : "other"
        : undefined,
      task: info.task ? (readKinds.has(info.task) ? info.task : "other") : undefined,
      code: info.code,
      ms: info.ms,
      reason: info.error === undefined ? undefined : reason(info.error),
    }) + "\n"
  );
}
export const logPath = () => folder() + "/application.log";
export function displayLogPath() {
  return windows ? logPath().split("/").join("\\") : logPath();
}

// 两次启动各保留最多 500 条。合并并发写入，磁盘慢时只保留最新快照。
export function journal(save: (data: string) => Promise<void>) {
  const lines: string[] = [];
  let pending: Promise<void> | undefined,
    dirty = false;
  async function drain() {
    try {
      while (dirty) {
        dirty = false;
        try {
          await save(lines.join(""));
        } catch {
          /* 日志失败不打断 Git 和设置操作。 */
        }
      }
    } finally {
      pending = undefined;
    }
  }
  return (line: string) => {
    lines.push(line);
    if (lines.length > 500) lines.shift();
    dirty = true;
    return (pending ??= drain());
  };
}
let record: ReturnType<typeof journal> | undefined;
export function startDiagnostics() {
  if (record) return;
  let ready = false;
  record = journal(async (data) => {
    if (!ready) {
      await mkdir(folder(), { recursive: true, mode: 0o700 });
      if ((await exists(logPath())) && (await stat(logPath())).size <= 128 * 1024)
        await writeFile(folder() + "/application.previous.log", await readFile(logPath()));
      ready = true;
    }
    await writeFile(logPath(), data);
  });
  diagnostic("startup");
}
export function diagnostic(event: Event, info?: Info) {
  return record?.(entry(event, info));
}
