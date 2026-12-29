import { run } from "process";
import { powershellArgs, windowsLiteral } from "../windows";
import { absoluteFolder, hostPath, repositoryKey } from "../platform";
import { checkWindowsName } from "../windows";
import type { Runtime, Tool, Tools } from "./tools";

export const toolFiles = { git: "git.exe", node: "node.exe", npx: "npx.cmd" } as const;

export function validateWindowsTools(tools: Tools) {
  for (const name of Object.keys(toolFiles) as Tool[]) {
    const path = tools[name];
    if (path === "") continue;
    if (
      typeof path !== "string" ||
      !absoluteFolder(path, true) ||
      path.includes(";") ||
      path.includes("%")
    )
      throw Error("Expected absolute path to " + toolFiles[name]);
    const normalized = hostPath(path, true);
    const parts = normalized.split("/").slice(normalized.startsWith("//") ? 2 : 1);
    if (
      (normalized.startsWith("//") && parts.length < 3) ||
      parts.at(-1)?.toLowerCase() !== toolFiles[name]
    )
      throw Error("Expected absolute path to " + toolFiles[name]);
    for (const part of parts) checkWindowsName(part);
  }
}

async function invoke(script: string) {
  const result = await run(
    "powershell.exe",
    powershellArgs(
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
        script,
    ),
    { timeoutMs: 8000 },
  );
  if (result.code !== 0) throw Error(result.stderr || "Tool detection failed");
  return result.stdout.trim();
}

// 只保存自定义目录前缀，系统 PATH 在进程启动时继承。保持首次出现的目录顺序。
export function windowsToolPath(tools: Tools) {
  const dirs = new Map<string, string>();
  for (const name of ["git", "node", "npx"] as const) {
    if (!tools[name]) continue;
    const path = hostPath(tools[name], true);
    const end = path.lastIndexOf("/");
    const dir = path
      .slice(0, end === 2 ? 3 : end)
      .split("/")
      .join("\\");
    const key = repositoryKey(dir, true);
    if (!dirs.has(key)) dirs.set(key, dir);
  }
  return [...dirs.values()].join(";");
}
function prependPath(prefix: string) {
  return prefix ? "$env:Path=" + windowsLiteral(prefix) + " + ';' + $env:Path" : "";
}

// 明确选择 .exe 和 .cmd，不加载用户 PowerShell 配置，也不执行同名的别名或 npx.ps1。
export async function detectWindows(tools: Tools): Promise<Runtime> {
  validateWindowsTools(tools);
  const path = windowsToolPath(tools);
  const paths = JSON.parse(
    await invoke(`
    $systemGit = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    ${prependPath(path)}
    $customGit = ${windowsLiteral(tools.git.split("/").join("\\"))}
    $paths = @{}
    foreach ($file in '${Object.values(toolFiles).join("','")}') {
      $name = [IO.Path]::GetFileNameWithoutExtension($file)
      if ($name -eq 'git' -and $customGit) {
        $item = Get-Item -LiteralPath $customGit -Force
        if ($item.PSIsContainer) { throw ('Not executable: ' + $name) }
        $paths[$name] = $item.FullName
        continue
      }
      if ($name -eq 'git') { $paths.git = [string]$systemGit.Source; continue }
      $match = Get-Command $file -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      $paths[$name] = [string]$match.Source
    }
    $paths | ConvertTo-Json -Compress`),
  );
  for (const key of ["node", "npx"] as const) {
    if (tools[key] && repositoryKey(paths[key], true) !== repositoryKey(tools[key], true))
      throw Error(paths[key] ? "PATH conflict: " + paths[key] : "Not executable: " + tools[key]);
  }
  return { paths, path };
}

export function windowsVersion(value: Runtime, name: Tool) {
  return invoke(`
    ${prependPath(value.path)}
    $tool = ${windowsLiteral(value.paths[name])}
    & $tool --version
    exit $LASTEXITCODE`);
}
