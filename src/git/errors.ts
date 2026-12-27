// 先匹配 Git 的具体原因，再匹配操作系统通用错误。诊断文件只写入类别。
const patterns = {
  cancelled: ["git authentication dialog' told us to quit"],
  ssh: [
    "permission denied (publickey",
    "host key verification failed",
    "could not open a connection to your authentication agent",
  ],
  authentication: [
    "authentication failed",
    "could not read username",
    "could not read password",
    "http basic: access denied",
    "invalid username or password",
    "returned error: 401",
  ],
  certificate: [
    "ssl certificate problem",
    "certificate verification failed",
    "server certificate verification failed",
  ],
  upstream: ["has no upstream branch", "no tracking information", "no upstream configured"],
  rejected: ["non-fast-forward", "[rejected] (fetch first)", "(fetch first)", "(stale info)"],
  overwrite: ["would be overwritten by", "would be removed by"],
  lock: ["index.lock"],
  hook: ["hook declined", "hook failed", "husky -", "pre-commit:", "commit-msg:"],
  gitMissing: ["git unavailable", "git: command not found", "failed to spawn git"],
  timeout: ["timeout", "timed out", "etimedout"],
  network: [
    "could not resolve",
    "failed to connect",
    "connection reset",
    "connection refused",
    "network is unreachable",
  ],
  conflict: ["conflict", "unmerged"],
  repository: ["not a git repository", "dubious ownership"],
  permission: [
    "access is denied",
    "permission denied",
    "eacces",
    "os error 5)",
    "returned error: 403",
  ],
  missing: ["not found", "no such file", "enoent", "os error 2)", "cannot find the file"],
  limit: ["exceeds", "too large"],
};
export function reason(error: unknown): keyof typeof patterns | "other" {
  const message = String(error).toLowerCase();
  for (const key of Object.keys(patterns) as (keyof typeof patterns)[])
    if (patterns[key].some((hint) => message.includes(hint))) return key;
  return "other";
}

// 未识别的文本保持原样，不推断写入结果，也不自动重试。
const hints: Partial<Record<ReturnType<typeof reason>, [string, string]>> = {
  cancelled: [
    "Sign-in cancelled. Run the operation again to sign in.",
    "已取消登录。重新执行操作即可再次登录。",
  ],
  ssh: [
    "Check the SSH host key, agent and repository access.",
    "请检查 SSH 主机密钥、代理和仓库访问权限。",
  ],
  authentication: [
    "Check the account, token and saved credentials for this remote.",
    "请检查远程仓库的账号、访问令牌和已保存凭据。",
  ],
  certificate: [
    "Verify the remote address and certificate trust chain.",
    "请核对远程地址和证书信任链。",
  ],
  upstream: ["Set an upstream branch before syncing.", "请先为当前分支设置上游分支。"],
  rejected: [
    "Fetch and review the remote changes before pushing again.",
    "请先抓取并检查远程变更，再决定如何推送。",
  ],
  overwrite: [
    "Review local files and commit, stash or back them up first.",
    "请先检查本地文件，提交、储藏或备份需要保留的内容。",
  ],
  lock: [
    "Check for another Git process and verify write access to the index.",
    "请检查是否有其他 Git 进程正在运行，并确认索引写入权限。",
  ],
  hook: [
    "Check the hook output and tool paths before retrying.",
    "请检查钩子输出和工具路径后再试。",
  ],
  gitMissing: ["Check Git in Settings → Tools.", "请在设置 → 工具中检查 Git 路径。"],
  timeout: [
    "The operation timed out. Verify the result before retrying.",
    "操作超时，请确认实际执行结果后再试。",
  ],
  network: [
    "Check the remote address, network and proxy settings.",
    "请检查远程地址、网络和代理设置。",
  ],
  conflict: ["Review conflicts in Changes before continuing.", "请在更改面板检查冲突后再继续。"],
  permission: [
    "Check access permissions for the file or remote repository.",
    "请检查文件或远程仓库的访问权限。",
  ],
  repository: ["Check the repository path and ownership.", "请检查仓库路径和所有者。"],
};
export function errorHint(message: string, zh: boolean) {
  return hints[reason(message)]?.[zh ? 1 : 0] ?? "";
}
