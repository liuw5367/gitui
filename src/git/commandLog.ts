export interface CommandLog {
  /** 同一次写入操作内递增的命令序号，用于更新运行中的命令。 */
  id: number;
  /** 命令启动时间，毫秒时间戳。 */
  at: number;
  /** 可复制的完整命令文本，固定为 git -C <仓库> <参数>。 */
  command: string;
  /** 命令结束后的耗时（毫秒）；运行中未定义。 */
  ms?: number;
  /** 退出码；null 表示被停止；运行中未定义。 */
  code?: number | null;
  /** 捕获的 stdout 全文；运行中未定义。 */
  stdout?: string;
  /** 捕获的 stderr 全文；运行中未定义。 */
  stderr?: string;
  /** 输出超过单命令上限时标记，日志仍保留已捕获部分。 */
  truncated?: boolean;
}

export type OperationState = "Running" | "Succeeded" | "Failed";

export interface OperationLog {
  id: number;
  /** 操作开始时间，毫秒时间戳。 */
  at: number;
  /** 写入操作名称，展示时经过翻译。 */
  label: string;
  state: OperationState;
  /** 从操作开始到完成的总耗时，含 Git 命令之间的等待。 */
  duration?: number;
  /** 操作失败时的完整错误文本；成功或运行中未定义。 */
  error?: string;
  commands: CommandLog[];
}

export type CommandKind =
  | "binary"
  | "subcommand"
  | "option"
  | "value"
  | "string"
  | "separator"
  | "space";

export interface CommandPart {
  text: string;
  kind: CommandKind;
}

// 单条命令保留的输出上限，避免异常大输出占满内存。
export const commandOutputLimit = 16 * 1024 * 1024;
// 整个日志保留的输出总预算，超出时淘汰最旧操作。
export const logOutputBudget = 16 * 1024 * 1024;
export const logOperationLimit = 60;

// 匹配协议后的用户名或令牌（scheme://user:token@host），只保留协议和主机。
const credentials = /\b([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi;
// 无需引号的常见参数：字母数字、下划线、@、百分号、加号、等号、冒号、逗号、点、斜杠和连字符。
const plain = /^[A-Za-z0-9_@%+=:,./-]+$/;

export function redactArgument(value: string) {
  return value.replace(credentials, "$1***@");
}

function shellQuote(value: string) {
  if (value && plain.test(value)) return value;
  // 单引号内只有单引号本身需要闭合、转义、再打开。
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export function formatCommand(path: string, args: string[]) {
  const parts = ["git", ...(path ? ["-C", path] : []), ...args];
  return parts.map((part, i) => (i === 0 ? part : shellQuote(redactArgument(part)))).join(" ");
}

// 按 shell 引号规则拆分展示命令，保留原始空白片段以便换行后仍可复制原文。
export function commandParts(command: string): CommandPart[] {
  const parts: CommandPart[] = [];
  let i = 0;
  let subcommand = false;
  let expectValue = false;
  let afterSeparator = false;
  const onlySpace = () => parts.every((part) => part.kind === "space");
  while (i < command.length) {
    const ch = command[i];
    if (/\s/.test(ch)) {
      let end = i + 1;
      while (end < command.length && /\s/.test(command[end])) end++;
      parts.push({ text: command.slice(i, end), kind: "space" });
      i = end;
      continue;
    }
    const start = i;
    let quoted = false;
    while (i < command.length && !/\s/.test(command[i])) {
      if (command[i] === "'") {
        quoted = true;
        i++;
        while (i < command.length && command[i] !== "'") i++;
        if (i < command.length) i++;
      } else if (command[i] === "\\") {
        i += Math.min(2, command.length - i);
      } else i++;
    }
    const token = command.slice(start, i);
    let kind: CommandKind;
    if (onlySpace()) kind = "binary";
    else if (expectValue) {
      kind = "value";
      expectValue = false;
    } else if (!subcommand) {
      if (token.startsWith("-")) {
        kind = "option";
        if (token === "-C" || token === "-c") expectValue = true;
      } else {
        kind = "subcommand";
        subcommand = true;
      }
    } else if (token === "--") {
      kind = "separator";
      afterSeparator = true;
    } else if (!afterSeparator && token.startsWith("-") && token !== "-") kind = "option";
    else if (quoted) kind = "string";
    else kind = "value";
    parts.push({ text: token, kind });
  }
  return parts;
}

export function outputSize(op: OperationLog) {
  let size = 0;
  for (const command of op.commands)
    size += (command.stdout?.length ?? 0) + (command.stderr?.length ?? 0);
  return size;
}

// 新操作在前；超过条数或总输出预算时从最旧操作淘汰，但至少保留最新一条。
export function retainOperations(list: OperationLog[]) {
  const kept = list.slice(0, logOperationLimit);
  let total = kept.reduce((sum, op) => sum + outputSize(op), 0);
  while (kept.length > 1 && total > logOutputBudget) {
    const dropped = kept.pop()!;
    total -= outputSize(dropped);
  }
  return kept;
}

// 命令 stderr 已展示与操作错误相同的文本时，不再重复显示错误摘要。
export function operationError(op: OperationLog) {
  const error = op.error ?? "";
  if (!error) return "";
  const bare = error.startsWith("Error: ") ? error.slice(7) : error;
  return op.commands.some((command) => (command.stderr ?? "").trim() === bare) ? "" : error;
}

// 复制整条操作记录：时间、操作名、状态、每条命令及其退出码和完整输出。
export function operationCopy(op: OperationLog, at: string) {
  const state = op.state === "Running" ? "running" : op.state === "Failed" ? "failed" : "succeeded";
  const lines = [at + " " + op.label + " · " + state];
  for (const command of op.commands) {
    lines.push("$ " + command.command);
    if (command.ms === undefined) lines.push("running");
    else
      lines.push(
        command.ms + " ms · " + (command.code === null ? "stopped" : "exit " + command.code),
      );
    if (command.stdout) lines.push("stdout:", command.stdout.replace(/\n$/, ""));
    if (command.stderr) lines.push("stderr:", command.stderr.replace(/\n$/, ""));
    if (command.truncated) lines.push("[output truncated]");
  }
  const error = operationError(op);
  if (error) lines.push("error:", error);
  return lines.join("\n");
}
