// 先匹配 Git 的具体原因，再匹配操作系统通用错误。诊断文件只写入类别。
const patterns = {
  stopped: ["fetch stopped.", "push stopped.", "operation stopped. verify remote status."],
  cancelled: ["git authentication dialog' told us to quit"],
  hostKey: [
    "host key verification failed",
    "remote host identification has changed",
    "no matching host key type found",
  ],
  agent: [
    "agent refused operation",
    "sign_and_send_pubkey: signing failed",
    "too many authentication failures",
    "could not open a connection to your authentication agent",
  ],
  ssh: ["permission denied (publickey", "no such identity:", "bad permissions: ignore key"],
  remoteHook: ["pre-receive hook declined", "update hook declined"],
  hookPath: [
    "node: command not found",
    "npx: command not found",
    "node: no such file or directory",
    "node: not found",
    "npx: not found",
    "pnpm: not found",
    "npm: not found",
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
  restoreStash: ["check stash "],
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
  stopped: [
    "Check local and remote references before retrying. Some updates may already have completed.",
    "请先核对本地和远端引用，部分更新可能已经完成。",
  ],
  cancelled: [
    "Sign-in cancelled. Run the operation again to sign in.",
    "已取消登录。重新执行操作即可再次登录。",
  ],
  hostKey: [
    "Verify the server fingerprint with the administrator before updating known_hosts.",
    "请先向管理员核实服务器指纹，再检查 known_hosts 中的主机记录。",
  ],
  agent: [
    "Check the SSH agent, unlock the key and verify the identity configured for this host.",
    "请检查 SSH 代理，解锁密钥并核对该主机使用的身份。",
  ],
  remoteHook: [
    "The server rejected the update. Check the remote policy and the output in Git Console.",
    "服务器钩子拒绝了更新。请查看 Git 控制台的远端输出并核对仓库规则。",
  ],
  hookPath: [
    "Check Node and npx in Settings → Tools. Hooks inherit the app PATH and may not load your shell profile.",
    "请在设置 → 工具中检查 Node 和 npx。钩子继承应用的 PATH，可能未加载终端配置。",
  ],
  ssh: [
    "Check the SSH key, remote username and repository access.",
    "请核对 SSH 密钥、远端用户名和仓库访问权限。",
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
  restoreStash: [
    "Check the current branch, Changes and the saved stash before retrying.",
    "请先核对当前分支、更改和保留的储藏，避免重复执行已完成的操作。",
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
