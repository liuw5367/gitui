import { runtime } from "../settings/tools";
import { imageScript } from "./imageScript";
import { spawn } from "process";

export class GitFailure extends Error {
  constructor(
    public operation: string,
    public code: number | null,
    message: string,
  ) {
    super(message || operation + " failed");
  }
}

export interface Entry {
  operation: string;
  ms: number;
  code: number | null;
}
function editor(id: string) {
  // 仅允许完整的 SHA-1 或 SHA-256 对象名，拒绝额外字符或命令。
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id)) throw Error("Invalid editor object");
  return "gitui_edit() { git cat-file blob " + id + ' > "$1"; }; gitui_edit';
}

type Options = {
  indexFile?: string;
  rewrite?: { plan: string; editor?: string };
  input?: string;
  timeout?: number;
  limit?: number;
  inspect?: (data: string) => void;
  chunk?: (data: string) => void;
};
const reads = [
  "blame",
  "--version",
  "rev-parse",
  "status",
  "diff",
  "diff-tree",
  "log",
  "show",
  "for-each-ref",
  "rev-list",
  "symbolic-ref",
  "ls-tree",
  "ls-files",
  "cat-file",
  "check-ref-format",
];

export class Git {
  private readonly tools = runtime;
  private tasks = new Set<() => void>();
  private closed = false;
  constructor(
    readonly path: string,
    private log: (entry: Entry) => void = () => {},
    private writable = false,
  ) {}
  get pending() {
    return this.tasks.size;
  }
  cancel() {
    this.closed = true;
    for (const stop of this.tasks) stop();
  }

  async run(args: string[], opts: Options = {}): Promise<string> {
    const operation = args[0];
    const emptyTree =
      operation === "hash-object" &&
      args.join(" ") === "hash-object -t tree --stdin" &&
      opts.input === "";
    const inspectRemote = operation === "remote" && (args.length === 1 || args[1] === "get-url");
    const changeRemote = operation === "remote" && (args[1] === "set-url" || args[1] === "remove");
    const inspectFetchRefspec =
      operation === "config" &&
      args.length === 3 &&
      args[1] === "--get-all" &&
      args[2].startsWith("remote.") &&
      args[2].endsWith(".fetch");
    const deleteTag =
      operation === "update-ref" &&
      args.length === 4 &&
      args[1] === "-d" &&
      args[2].startsWith("refs/tags/");
    if (operation === "update-ref" && !deleteTag) throw Error("Unavailable reference operation");
    const inspectRebase =
      operation === "rebase" && args.length === 2 && args[1] === "--show-current-patch";
    const inspectStash =
      operation === "stash" &&
      args.length === 4 &&
      args[1] === "list" &&
      ((args[2] === "-1" && args[3] === "--format=%H%x00%gs") ||
        (args[2] === "-z" && args[3] === "--format=%H%x00%gs%x00%P%x00%ct"));
    if (operation === "stash" && !inspectStash && !["push", "apply", "drop"].includes(args[1]))
      throw Error("Unavailable stash operation");
    if (
      this.closed ||
      (!inspectStash &&
        !inspectRebase &&
        !inspectFetchRefspec &&
        !inspectRemote &&
        !reads.includes(operation) &&
        !emptyTree &&
        !(
          this.path &&
          this.writable &&
          (changeRemote ||
            [
              "stash",
              "commit",
              "write-tree",
              "read-tree",
              "add",
              "reset",
              "push",
              "rm",
              "restore",
              "apply",
              "switch",
              "branch",
              "tag",
              "update-ref",
              "fetch",
              "pull",
              "merge",
              "rebase",
              "cherry-pick",
              "revert",
              "hash-object",
            ].includes(operation))
        ))
    )
      throw Error("Unavailable Git operation");
    if (operation === "read-tree" && !opts.indexFile) throw Error("Expected a temporary index");
    if (
      opts.indexFile &&
      (!this.writable ||
        !opts.indexFile.startsWith("/") ||
        !opts.indexFile.includes("/gitui-partial-"))
    )
      throw Error("Unexpected temporary index");
    if (opts.rewrite && (!this.writable || operation !== "rebase" || args[1] !== "-i"))
      throw Error("Unexpected editor request");

    // 目录只作为 Git 参数传递。不开启宿主对整个文件系统的写权限。
    return this.execute(
      operation,
      "git",
      [
        "--no-optional-locks",
        "--no-pager",
        // stash push -u 内部清理未跟踪文件会使用 Git 自己的路径表达式。此调用没有用户路径参数。
        ...(operation === "stash" &&
        args.length === 5 &&
        args[1] === "push" &&
        args[2] === "--include-untracked" &&
        args[3] === "-m"
          ? []
          : ["--literal-pathspecs"]),
        "-c",
        "core.fsmonitor=false",
        "-c",
        "color.ui=false",
        "-c",
        "core.quotePath=false",
        // 继续合并或变基时保留原提交消息，避免在无终端的 GUI 内等待编辑器。
        ...(args[1] === "--continue" &&
        (operation === "merge" ||
          operation === "rebase" ||
          operation === "cherry-pick" ||
          operation === "revert")
          ? ["-c", "core.editor=true"]
          : []),
        ...(opts.rewrite
          ? [
              "-c",
              "sequence.editor=" + editor(opts.rewrite.plan),
              "-c",
              "core.editor=" + (opts.rewrite.editor ? editor(opts.rewrite.editor) : "true"),
              "-c",
              opts.rewrite.editor ? "commit.cleanup=verbatim" : "commit.cleanup=strip",
            ]
          : []),
        ...(this.path ? ["-C", this.path] : []),
        ...args,
      ],
      opts,
      operation === "diff" && args[1] === "--no-index",
    );
  }

  async mediaInfo(path: string, oid: string, mode: "size" | "fit" | "pair" | "image") {
    if (
      !this.path ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      path.includes("\0")
    )
      throw Error("Invalid image path");
    if (oid) {
      // 只允许完整的 Git 对象名，不传引用、路径或选项给子进程。
      if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(oid)) throw Error("Invalid blob");
      const size = Number(
        await this.execute(
          "cat-file",
          "git",
          ["--no-replace-objects", "-C", this.path, "cat-file", "-s", oid],
          {},
        ),
      );
      if (!Number.isSafeInteger(size) || size < 0) throw Error("Invalid object size");
      if (mode === "size") return JSON.stringify({ size });
      if (size > 4 * 1024 * 1024) return JSON.stringify({ size, message: "Image exceeds 4 MiB" });
    }
    return this.execute(
      "image",
      "osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        imageScript,
        this.path,
        path,
        oid,
        mode,
        this.tools?.paths.git ?? "/usr/bin/git",
      ],
      { timeout: 15000, limit: 12 * 1024 * 1024 },
    );
  }

  private execute(
    operation: string,
    executable: "git" | "osascript",
    args: string[],
    opts: Options,
    noIndex = false,
  ) {
    return new Promise<string>((resolve, reject) => {
      if (this.closed) return reject(Error("Cancelled"));
      const started = Date.now();
      const tools = executable === "git" ? this.tools : undefined;
      const child = spawn(
        tools || opts.indexFile ? "env" : executable,
        tools || opts.indexFile
          ? [
              ...(tools ? ["PATH=" + tools.path] : []),
              ...(opts.indexFile ? ["GIT_INDEX_FILE=" + opts.indexFile] : []),
              tools?.paths.git ?? executable,
              ...args,
            ]
          : args,
        { timeoutMs: opts.timeout ?? 30000, stdin: opts.input === undefined ? "null" : "pipe" },
      );
      const stop = () => child.kill();
      this.tasks.add(stop);
      let output = "",
        error = "",
        failure = "";
      child.on("stderr", (text) => {
        error = (error + text).slice(0, 1024);
      });
      child.on("stdout", (text) => {
        if (failure || this.closed) return;
        try {
          opts.inspect?.(text);
          if (opts.chunk) opts.chunk(text);
          else if (output.length + text.length <= (opts.limit ?? 16 * 1024 * 1024)) output += text;
          else throw Error("Output exceeds preview limit");
        } catch (e) {
          failure = String(e);
          output = "";
          stop();
        }
      });
      child.on("exit", (e) => {
        this.tasks.delete(stop);
        const code = e.code ?? null;
        // 日志只记录命令种类、时长与退出码，绝不保留参数和文件内容。
        this.log({ operation, ms: Date.now() - started, code });
        if (this.closed) reject(Error("Cancelled"));
        // --no-index 以 1 表示发现差异。
        else if ((code !== 0 && !(code === 1 && noIndex && output)) || failure || e.error)
          reject(
            new GitFailure(
              operation,
              code,
              failure || e.error || error.trim() || e.signal || "Command failed",
            ),
          );
        else resolve(output);
      });
      if (opts.input !== undefined) {
        try {
          child.write(opts.input);
          child.end();
        } catch (e) {
          failure = String(e);
          output = "";
          stop();
        }
      }
    });
  }
}
