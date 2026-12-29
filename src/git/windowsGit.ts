import { powershellArgs, windowsLiteral } from "../windows";

// ProcessStartInfo.Arguments 按 Windows 双引号规则传递参数。引号前的反斜杠要翻倍，
// 结束引号前也要翻倍，避免路径末尾的反斜杠吞掉分隔符。
export function windowsArg(value: string) {
  if (value.includes("\0")) throw Error("Invalid Git argument");
  let result = '"',
    slashes = 0;
  for (const char of value) {
    if (char === "\\") {
      slashes++;
      continue;
    }
    result += "\\".repeat(char === '"' ? slashes * 2 + 1 : slashes) + char;
    slashes = 0;
  }
  return result + "\\".repeat(slashes * 2) + '"';
}

// NSH 的进程权限只列出固定命令。自定义 Git 使用系统 PowerShell 启动，
// 通过标准输入首行传入参数，余下字节原样转发，避免补丁、NUL 分隔和换行被转换。
export function windowsGit(
  git: string,
  args: string[],
  indexFile?: string,
  path = "",
  remote = false,
) {
  const header =
    JSON.stringify({ git, path, remote, args: args.map(windowsArg).join(" "), indexFile }) + "\n";
  const command = `
    $ErrorActionPreference='Stop'
    $source = [Console]::OpenStandardInput()
    $line = New-Object IO.MemoryStream
    while (($byte = $source.ReadByte()) -ne 10) {
      if ($byte -lt 0) { throw 'Missing Git arguments' }
      $line.WriteByte($byte)
    }
    $request = [Text.Encoding]::UTF8.GetString($line.ToArray()) | ConvertFrom-Json
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $request.git
    $start.Arguments = $request.args
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    if ($request.remote) { $start.EnvironmentVariables['GIT_TERMINAL_PROMPT'] = '0' }
    if ($request.path) { $start.EnvironmentVariables['PATH'] = $request.path + ';' + $env:Path }
    if ($request.indexFile) { $start.EnvironmentVariables['GIT_INDEX_FILE'] = $request.indexFile }
    $child = [Diagnostics.Process]::Start($start)
    try {
      $stdout = $child.StandardOutput.BaseStream.CopyToAsync([Console]::OpenStandardOutput())
      $stderr = $child.StandardError.BaseStream.CopyToAsync([Console]::OpenStandardError())
      try { $source.CopyTo($child.StandardInput.BaseStream) } finally { $child.StandardInput.Close() }
      $child.WaitForExit()
      $stdout.Wait()
      $stderr.Wait()
      exit $child.ExitCode
    } finally { $child.Dispose() }`;
  return { args: powershellArgs(command), header };
}

// 取消操作后仍须清理本次分配的临时索引，不能依赖已关闭的 Git 实例。
export function cleanupArgs(file: string) {
  return powershellArgs(
    `$ErrorActionPreference='Stop'; $file=${windowsLiteral(file)}; [IO.File]::Delete($file); [IO.File]::Delete($file+'.lock')`,
  );
}
