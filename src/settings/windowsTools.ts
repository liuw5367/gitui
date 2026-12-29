import { run } from "process";
import { powershellArgs, windowsLiteral } from "../windows";
import type { Runtime, Tool } from "./tools";

export const toolFiles = { git: "git.exe", node: "node.exe", npx: "npx.cmd" } as const;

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

// 明确选择 .exe 和 .cmd，不加载用户 PowerShell 配置，也不执行同名的别名或 npx.ps1。
export async function detectWindows(): Promise<Runtime> {
  const paths = JSON.parse(
    await invoke(`
    $paths = @{}
    foreach ($file in '${Object.values(toolFiles).join("','")}') {
      $name = [IO.Path]::GetFileNameWithoutExtension($file)
      $match = Get-Command $file -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      $paths[$name] = [string]$match.Source
    }
    $paths | ConvertTo-Json -Compress`),
  );
  return { paths, path: "" };
}

export function windowsVersion(value: Runtime, name: Tool) {
  return invoke(`
    $tool = ${windowsLiteral(value.paths[name])}
    & $tool --version
    exit $LASTEXITCODE`);
}
