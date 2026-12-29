import { run } from "process";
import { absoluteFolder, hostPath } from "./platform";

// PowerShell -Command 会再次解析命令行。路径只传 UTF-16 数值，避免引号、$ 和换行变成脚本。
function literal(value: string) {
  const units: number[] = [];
  for (let i = 0; i < value.length; i++) units.push(value.charCodeAt(i));
  return "(-join [char[]]@(" + units.join(",") + "))";
}
// 按层检查工作区路径，拒绝目录联接、符号链接和嵌套仓库。
const inspect = `
  $item = Get-Item -LiteralPath $root -Force
  if ($relative) {
    foreach ($part in $relative.Split('/')) {
      $item = Get-Item -LiteralPath ([IO.Path]::Combine($item.FullName,$part)) -Force
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsupported link' }
      if ($item.PSIsContainer -and (Test-Path -LiteralPath ([IO.Path]::Combine($item.FullName,'.git')))) { throw 'Nested repository' }
    }
  }`;
const scripts = {
  folders:
    inspect +
    `
    $names = @(foreach ($child in $item.GetDirectories()) {
      if ($child.Name -eq '.git' -or ($child.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
      if (!(Test-Path -LiteralPath ([IO.Path]::Combine($child.FullName,'.git')))) { $child.Name }
    })
    ConvertTo-Json -InputObject $names -Compress`,
  size:
    inspect +
    `
    if ($item.PSIsContainer) { throw 'Not a regular file' }
    @{size=$item.Length} | ConvertTo-Json -Compress`,
  removeFile:
    inspect +
    `
    if ($item.PSIsContainer) { throw 'Not a regular file' }
    [IO.File]::Delete($item.FullName)`,
  scan: `
    $queue = New-Object 'System.Collections.Generic.Stack[string]'
    $queue.Push($root)
    $found = New-Object 'System.Collections.Generic.List[string]'
    $seen = $skipped = 0
    while ($queue.Count -and $seen -lt 30000 -and $found.Count -lt 1000) {
      $seen++
      $dir = $queue.Pop()
      try {
        $item = Get-Item -LiteralPath $dir -Force
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $skipped++; continue }
        if (Test-Path -LiteralPath ([IO.Path]::Combine($dir,'.git'))) { $found.Add($item.FullName); continue }
        foreach ($child in $item.GetDirectories()) {
          if ($child.Name.StartsWith('.') -or $child.Name -in 'node_modules','target','DerivedData','Pods') { continue }
          if (!($child.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $queue.Push($child.FullName) }
        }
      } catch { $skipped++ }
    }
    @{found=$found.ToArray(); skipped=$skipped; limited=($queue.Count -gt 0)} | ConvertTo-Json -Compress`,
  template: `
    $file = Get-Item -LiteralPath $root -Force
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Cannot read commit template' }
    if ($file.Length -gt 131072) { throw 'Commit template exceeds 128 KiB' }
    $utf8 = [Text.UTF8Encoding]::new($false,$true)
    ConvertTo-Json -Compress -InputObject ($utf8.GetString([IO.File]::ReadAllBytes($file.FullName)))`,
  repository: `
    if (!(Test-Path -LiteralPath $root -PathType Container)) { throw 'Missing directory' }
    Start-Process -FilePath ($env:SystemRoot + '\\explorer.exe') -ArgumentList ('' + [char]34 + $root + [char]34)`,
  terminal: `
    Start-Process -FilePath ($env:SystemRoot + '\\System32\\cmd.exe') -ArgumentList '/D' -WorkingDirectory $root`,
  reveal: `
    Start-Process -FilePath ($env:SystemRoot + '\\explorer.exe') -ArgumentList ('/select,' + [char]34 + $root + [char]34)`,
};
export function windowsCommand(action: keyof typeof scripts, path: string, relative = "") {
  if ((action === "removeFile" || action === "size") && !relative) throw Error("Missing file");
  if (
    relative &&
    relative
      .split("/")
      .some(
        (part) =>
          !part ||
          part.endsWith(".") ||
          part.endsWith(" ") ||
          part.toLowerCase() === ".git" ||
          [...part].some((c) => '\\:"<>|?*\0'.includes(c)),
      )
  )
    throw Error("Invalid file name");
  if (
    !absoluteFolder(path, true) ||
    path.includes('"') ||
    path.includes("\uFFFD") ||
    hostPath(path, true).split("/").includes("..")
  )
    throw Error("Invalid Windows path");
  return (
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $root=" +
    literal(path.split("/").join("\\")) +
    "; $relative=" +
    literal(relative) +
    "; " +
    scripts[action]
  );
}
export async function windowsAction(action: keyof typeof scripts, path: string, relative = "") {
  const command = windowsCommand(action, path, relative);
  const out = await run(
    "powershell.exe",
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
    { timeoutMs: action === "scan" ? 60000 : 10000 },
  );
  if (out.code !== 0) throw Error(out.stderr || action + " failed");
  return out.stdout;
}
