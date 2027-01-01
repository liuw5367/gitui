import { windowsPromptHelper } from "./windowsPrompt";
import { cleanupArgs, windowsGit } from "./windowsGit";
import { fullObjectId } from "./parse";
import { diagnostic } from "../diagnostics";
import { windowsExport, windowsImage } from "./windowsMedia";
import { powershellArgs, windowsAction, windowsFile } from "../windows";
import { indexArgs } from "./windowsIndex";
import { absoluteFolder, gitPath, macTools, windows, unsupported } from "../platform";
import { templateScript } from "./messageTemplate";
import { exportScript } from "./exportBlob";
import { checkName, fileScript, type Operation } from "./fileOperation";
import { runtime } from "../settings/tools";
import { promptHelper, remoteOperation, cleanRemoteMessage } from "./askPass";
import { commandOutputLimit, formatCommand, type CommandLog } from "./commandLog";
import { imageScript } from "./imageScript";
import { run, spawn } from "process";

export class GitFailure extends Error {
  constructor(
    public operation: string,
    public code: number | null,
    message: string,
  ) {
    super(message || operation + " failed");
  }
}

function editor(id: string) {
  // 仅允许完整的 SHA-1 或 SHA-256 对象名，拒绝额外字符或命令。
  if (!fullObjectId(id)) throw Error("Invalid editor object");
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
  "grep",
  "blame",
  "--version",
  "rev-parse",
  "merge-base",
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
  private serial = 0;
  // 只有写入会话传入日志回调；回调在命令开始和结束时各触发一次。
  constructor(
    readonly path: string,
    private log?: (entry: CommandLog, done: boolean) => void,
    private writable = false,
  ) {}
  get pending() {
    return this.tasks.size;
  }
  get cancelled() {
    return this.closed;
  }
  cancel() {
    if (this.closed) return;
    this.closed = true;
    for (const stop of this.tasks) stop();
  }

  async messageTemplate() {
    // 命令参数固定，模板路径只作为文件名传递。Git 负责展开用户目录和处理注释字符。
    const args = ["--no-optional-locks", "-C", this.path];
    let path: string;
    try {
      path = (
        await this.execute(
          "config",
          "git",
          [...args, "config", "--path", "--get", "commit.template"],
          {},
        )
      ).trimEnd();
    } catch (e) {
      if (e instanceof GitFailure && e.code === 1) return null;
      throw e;
    }
    if (!path) return null;
    const absolute = absoluteFolder(path) ? path : this.path + "/" + path;
    const raw: string = JSON.parse(
      windows
        ? await windowsAction("template", absolute)
        : await this.execute(
            "template",
            "osascript",
            ["-l", "JavaScript", "-e", templateScript, absolute],
            {},
          ),
    );
    if (raw.includes("\0")) throw Error("Invalid commit template");
    return this.execute("stripspace", "git", [...args, "stripspace", "--strip-comments"], {
      input: raw,
    });
  }
  async run(args: string[], opts: Options = {}): Promise<string> {
    const operation = args[0];
    // 搜索只能以固定纯文本参数调用，禁止打开外部分页器或读取模式文件。
    if (operation === "grep") {
      const end = args.indexOf("-e");
      if (
        args.slice(1, 9).join(" ") !==
          "-n -z --column -C2 -I -F --no-textconv --no-recurse-submodules" ||
        end < 9 ||
        args.slice(9, end).some((flag) => !["--untracked", "-i", "-w"].includes(flag)) ||
        !args[end + 1] ||
        args[end + 2] !== "--" ||
        args.length > end + 4
      )
        throw Error("Unavailable search operation");
    }
    const listTrees =
      operation === "worktree" &&
      args.length === 4 &&
      args[1] === "list" &&
      args[2] === "--porcelain" &&
      args[3] === "-z";
    const linkedWrite =
      (operation === "worktree" &&
        ((args[1] === "remove" && args[2] === "--" && args.length === 4) ||
          (args[1] === "add" && args[2] === "--" && args.length === 5) ||
          (args[1] === "add" &&
            args[2] === "-b" &&
            args[4] === "--" &&
            args[6] === "HEAD" &&
            args.length === 7))) ||
      (operation === "submodule" &&
        args.length === 6 &&
        args[1] === "update" &&
        args[2] === "--init" &&
        args[3] === "--checkout" &&
        args[4] === "--");
    const emptyTree =
      operation === "hash-object" &&
      args.join(" ") === "hash-object -t tree --stdin" &&
      opts.input === "";
    // 合并预览只读临时文件，结果经 stdout 返回，不能覆盖第一个输入文件。
    const previewMerge = operation === "merge-file" && this.writable && args[1] === "--stdout";
    const inspectRemote = operation === "remote" && (args.length === 1 || args[1] === "get-url");
    // 仅允许在删除标签时查询指定远程的精确标签引用。
    const inspectRemoteTag =
      this.writable &&
      operation === "ls-remote" &&
      args.length === 6 &&
      args[1] === "--refs" &&
      args[2] === "--tags" &&
      args[3] === "--" &&
      !!args[4] &&
      !args[4].startsWith("-") &&
      args[5].startsWith("refs/tags/");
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
    const undoTip =
      operation === "update-ref" &&
      args.length === 6 &&
      args[1] === "-m" &&
      args[2] === "undo last commit" &&
      args[3].startsWith("refs/heads/") &&
      fullObjectId(args[4]) &&
      fullObjectId(args[5]);
    if (operation === "update-ref" && !deleteTag && !undoTip)
      throw Error("Unavailable reference operation");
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
      (!listTrees &&
        !previewMerge &&
        !inspectStash &&
        !inspectRebase &&
        !inspectFetchRefspec &&
        !inspectRemote &&
        !inspectRemoteTag &&
        !reads.includes(operation) &&
        !emptyTree &&
        !(
          this.path &&
          this.writable &&
          (linkedWrite ||
            changeRemote ||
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
    if (opts.indexFile !== undefined && !this.temporaryIndexes.has(opts.indexFile))
      throw Error("Unexpected temporary index");
    if (opts.rewrite && (!this.writable || operation !== "rebase" || args[1] !== "-i"))
      throw Error("Unexpected editor request");

    // 日志只保留操作本身的变更命令；校验、状态、引用和临时索引查询不进入日志。
    const query =
      listTrees ||
      previewMerge ||
      emptyTree ||
      inspectRemote ||
      inspectRemoteTag ||
      inspectFetchRefspec ||
      inspectRebase ||
      inspectStash ||
      reads.includes(operation) ||
      operation === "hash-object" ||
      operation === "write-tree" ||
      operation === "read-tree" ||
      (operation === "apply" && args.includes("--check")) ||
      (operation === "remote" && !changeRemote);
    // 临时索引只用于准备部分提交，只保留最终 commit 命令本身。
    const command =
      query || (opts.indexFile && operation !== "commit") ? undefined : formatCommand(args);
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
        ...(remoteOperation(operation)
          ? ["-c", "credential.helper=" + (windows ? windowsPromptHelper : promptHelper)]
          : []),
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
      command,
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
      if (!fullObjectId(oid)) throw Error("Invalid blob");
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
    if (windows) {
      if (mode === "size") return windowsAction("size", this.path, path);
      return this.execute(
        "image",
        "powershell.exe",
        powershellArgs(windowsImage(this.path, path, oid, mode, this.tools?.paths.git)),
        { timeout: 15000, limit: 12 * 1024 * 1024 },
      );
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
        this.tools?.paths.git ?? macTools.git,
      ],
      { timeout: 15000, limit: 12 * 1024 * 1024 },
    );
  }

  // 预览与部分提交共用申请和释放路径。执行时校验当前实例的活动索引，拒绝任意传入路径。
  private readonly temporaryIndexes = new Set<string>();
  async withTemporaryIndex<T>(work: (indexFile: string, root: string) => Promise<T>) {
    if (!this.writable || !this.path) throw Error("Missing repository");
    const root = gitPath(await this.run(["rev-parse", "--absolute-git-dir"]));
    if (!absoluteFolder(root) || root.includes("\uFFFD")) throw Error("Unsupported Git directory");
    const indexFile =
      root + "/gitui-partial-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    this.temporaryIndexes.add(indexFile);
    try {
      return await work(indexFile, root);
    } finally {
      this.temporaryIndexes.delete(indexFile);
      const cleanup = windows
        ? await run("powershell.exe", cleanupArgs(indexFile), { timeoutMs: 10000 })
        : await run(macTools.remove, ["-f", "--", indexFile, indexFile + ".lock"], {
            timeoutMs: 10000,
          });
      if (cleanup.code !== 0) diagnostic("unsupported", { operation: "index-cleanup" });
    }
  }

  // 临时索引的 commit 不会检查真实索引锁。不要删除或接管其他进程持有的锁。
  async checkIndexLock() {
    if (!this.writable || !this.path) throw Error(unsupported);
    const index = gitPath(
      await this.run(["rev-parse", "--path-format=absolute", "--git-path", "index"]),
    );
    if (!absoluteFolder(index) || index.includes("\uFFFD"))
      throw Error("Unsupported Git index path");
    const script = `
      ObjC.import("Foundation");
      function run(args) {
        const attrs = $.NSFileManager.defaultManager.attributesOfItemAtPathError(args[0], null);
        return attrs && !attrs.isNil() ? "locked" : "free";
      }`;
    const result = windows
      ? await this.execute("index-lock", "git", indexArgs("lock", index + ".lock"), {})
      : await this.execute(
          "index-lock",
          "osascript",
          ["-l", "JavaScript", "-e", script, index + ".lock"],
          {},
        );
    if (result.trim() !== "free") throw Error("Git index.lock exists. Commit was not started.");
  }

  // write-tree 即使使用 --no-optional-locks 也可能回写缓存树。预览只操作独立副本，
  // 保留真实索引中的 skip-worktree、intent-to-add、分离索引等信息。
  async previewIndexTree() {
    const script = `
      ObjC.import("Foundation");
      function run(args){
        const fm=$.NSFileManager.defaultManager;
        const attrs=fm.attributesOfItemAtPathError(args[0],null);
        if(!attrs||attrs.isNil())return "missing";
        if(ObjC.unwrap(attrs.objectForKey("NSFileType"))!=="NSFileTypeRegular"||
           !fm.copyItemAtPathToPathError(args[0],args[1],null))throw Error("Cannot snapshot Git index");
        return "copied";
      }`;
    return this.withTemporaryIndex(async (indexFile, root) => {
      const state = windows
        ? await this.execute(
            "snapshot",
            "git",
            indexArgs("snapshot", root + "/index", indexFile),
            {},
          )
        : await this.execute(
            "snapshot",
            "osascript",
            ["-l", "JavaScript", "-e", script, root + "/index", indexFile],
            {},
          );
      if (windows && !["missing", "copied"].includes(state.trim()))
        throw Error("Cannot snapshot Git index");
      if (state.trim() === "missing") await this.run(["read-tree", "--empty"], { indexFile });
      return (await this.run(["write-tree"], { indexFile })).trim();
    });
  }
  async exportBlob(oid: string, name: string, dest: string) {
    checkName(name);
    // 只允许完整的 SHA-1 或 SHA-256 对象 ID，禁止引用、路径及参数。
    if (!this.path || !fullObjectId(oid)) throw Error("Invalid blob");
    if (windows) {
      const command = windowsExport(this.path, oid, name, dest, this.tools?.paths.git);
      return JSON.parse(
        await this.execute("export", "powershell.exe", powershellArgs(command), { timeout: 60000 }),
      ) as string;
    }
    if (
      dest &&
      (!dest.startsWith("/") ||
        dest.split("/").some((n) => n.toLowerCase() === ".git" || n === ".."))
    )
      throw Error("Invalid export path");
    return JSON.parse(
      await this.execute(
        "export",
        "osascript",
        [
          "-l",
          "JavaScript",
          "-e",
          exportScript,
          this.path,
          oid,
          this.tools?.paths.git ?? macTools.git,
          name,
          dest,
        ],
        { timeout: 60000 },
      ),
    ) as string;
  }
  async folders(path: string) {
    if (!this.path) throw Error("Missing repository");
    if (path) for (const part of path.split("/")) checkName(part);
    const names: string[] = JSON.parse(
      windows
        ? await windowsAction("folders", this.path, path)
        : await this.execute(
            "folders",
            "osascript",
            ["-l", "JavaScript", "-e", fileScript, this.path, path, "", "folders", "folder"],
            {},
          ),
    );
    const rows = names.map((n) => (path ? path + "/" : "") + n + "/");
    if (!rows.length) return rows;
    // check-ignore 退出码 1 表示没有被忽略的目录，其他错误仍需上报。
    const ignored = await this.execute(
      "check-ignore",
      "git",
      ["-C", this.path, "check-ignore", "--stdin", "-z"],
      { input: rows.join("\0") + "\0" },
    ).catch((error) => {
      if (error instanceof GitFailure && error.code === 1) return "";
      throw error;
    });
    const excluded = new Set(ignored.split("\0"));
    return rows.filter((n) => !excluded.has(n));
  }
  async fileStamp(path: string, folder: boolean) {
    if (!this.path) throw Error("Missing repository");
    if (path) for (const part of path.split("/")) checkName(part);
    if (windows) return windowsFile(this.path, path, folder);
    return (
      await this.execute(
        "inspect",
        "osascript",
        [
          "-l",
          "JavaScript",
          "-e",
          fileScript,
          this.path,
          path,
          "",
          "inspect",
          folder ? "folder" : "file",
        ],
        {},
      )
    ).trim();
  }
  changeFile(path: string, to: string, action: Operation, folder: boolean, stamp: string) {
    if (!this.path || !this.writable) throw Error("Missing writable repository");
    if (windows) return windowsFile(this.path, path, folder, { action, to, stamp });
    return this.execute(
      "file",
      "osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        fileScript,
        this.path,
        path,
        to,
        action,
        folder ? "folder" : "file",
        stamp,
      ],
      { timeout: 30000 },
    );
  }

  private execute(
    operation: string,
    executable: "git" | "osascript" | "powershell.exe",
    args: string[],
    opts: Options,
    noIndex = false,
    command?: string,
  ) {
    return new Promise<string>((resolve, reject) => {
      if (this.closed) return reject(Error("Cancelled"));
      const started = Date.now();
      const id = ++this.serial;
      if (command) this.log?.({ id, at: started, command }, false);
      if (windows && executable === "osascript") {
        diagnostic("unsupported", { operation });
        return reject(Error(unsupported));
      }
      const tools = !windows && executable === "git" ? this.tools : undefined;
      // 两端均在已有助手之后追加交互提示，并禁止 Git 退回无终端的命令行输入。
      const remote = executable === "git" && remoteOperation(operation);
      const auth = !windows && remote;
      const custom =
        windows && executable === "git" && (this.tools?.path || remote)
          ? windowsGit(
              this.tools?.paths.git || "git.exe",
              args,
              opts.indexFile,
              this.tools?.path,
              remote,
            )
          : undefined;
      if (!custom && windows && opts.indexFile) args = indexArgs("git", opts.indexFile, ...args);
      const input = custom ? custom.header + (opts.input ?? "") : opts.input;
      const wrapped = !windows && (!!tools || !!opts.indexFile || auth);
      const child = spawn(
        custom ? "powershell.exe" : wrapped ? "env" : executable,
        wrapped
          ? [
              ...(auth ? ["GIT_TERMINAL_PROMPT=0"] : []),
              ...(tools ? ["PATH=" + tools.path] : []),
              ...(opts.indexFile ? ["GIT_INDEX_FILE=" + opts.indexFile] : []),
              tools?.paths.git ?? executable,
              ...args,
            ]
          : (custom?.args ?? args),
        {
          timeoutMs: opts.timeout ?? (remote && windows ? 120000 : 30000),
          stdin: input === undefined ? "null" : "pipe",
        },
      );
      const stop = () => child.kill();
      this.tasks.add(stop);
      let output = "",
        error = "",
        failure = "";
      let capturedOut = "",
        capturedErr = "",
        truncated = false;
      // 日志输出独立于预览缓冲，不受 inspect、chunk 和预览上限影响。
      const capture = (target: "out" | "err", text: string) => {
        const remaining = commandOutputLimit - capturedOut.length - capturedErr.length;
        if (remaining <= 0) {
          if (text) truncated = true;
          return;
        }
        const part = text.length <= remaining ? text : text.slice(0, remaining);
        if (target === "out") capturedOut += part;
        else capturedErr += part;
        if (part.length < text.length) truncated = true;
      };
      child.on("stderr", (text) => {
        if (command) capture("err", text);
        error = (error + text).slice(0, remote ? 8192 : 1024);
      });
      child.on("stdout", (text) => {
        if (command) capture("out", text);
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
        if (remote) {
          failure = cleanRemoteMessage(failure || e.error || "");
          error = cleanRemoteMessage(error);
          capturedOut = cleanRemoteMessage(capturedOut);
          capturedErr = cleanRemoteMessage(capturedErr);
        }
        // 忽略常规探测的空结果和 diff --no-index 表示不同的返回码。
        const failed = !!(failure || e.error || (code !== 0 && !(code === 1 && noIndex && output)));
        if (
          !this.closed &&
          (command ||
            operation === "--version" ||
            Date.now() - started >= 2000 ||
            (failed &&
              !(
                code === 1 &&
                ["grep", "rev-parse", "symbolic-ref", "config", "check-ignore"].includes(operation)
              )))
        )
          diagnostic("git.exit", {
            operation,
            code,
            ms: Date.now() - started,
            error: failed ? failure || e.error || error || e.signal || "failed" : undefined,
          });
        // 命令日志只保存在内存中；完整命令在格式化时脱敏 URL 凭据，stdin 不记录。
        if (command)
          this.log?.(
            {
              id,
              at: started,
              command,
              ms: Date.now() - started,
              code,
              stdout: capturedOut,
              stderr: capturedErr,
              truncated,
            },
            true,
          );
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
      if (input !== undefined) {
        try {
          child.write(input);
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
