import { canOpenMedia } from "./git/media";
import { recycleSetup } from "./windowsRecycle";
import type { Operation } from "./git/fileOperation";
import { run } from "process";
import { absoluteFolder, hostPath } from "./platform";

// PowerShell -Command 会再次解析命令行。路径只传 UTF-16 数值，避免引号、$ 和换行变成脚本。
export function windowsLiteral(value: string) {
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
      if ($item.Name -eq '.git' -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsupported link' }
      if ($item.PSIsContainer -and (Test-Path -LiteralPath ([IO.Path]::Combine($item.FullName,'.git')))) { throw 'Nested repository' }
    }
  }`;
// Windows 的设备名带扩展名时仍然保留，末尾空格和点也可能被系统折叠。
export function checkWindowsName(name: string) {
  const stem = name.split(".")[0].trimEnd().toUpperCase();
  if (
    !name ||
    name.endsWith(".") ||
    name.endsWith(" ") ||
    name.toLowerCase() === ".git" ||
    [...name].some((c) => c.charCodeAt(0) < 32 || '\\/:"<>|?*\uFFFD'.includes(c)) ||
    ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].includes(stem) ||
    (stem.length === 4 &&
      ["COM", "LPT"].includes(stem.slice(0, 3)) &&
      "123456789¹²³".includes(stem[3]))
  )
    throw Error("Invalid file name");
}

// 默认关联可能会执行脚本或快捷方式。只把已知文档、源码和媒体交给系统。
const documents = new Set(
  "txt md markdown log csv tsv json jsonl xml yaml yml toml ini diff patch css scss less ts tsx jsx vue rs go java c cpp h hpp cs swift doc docx xls xlsx ppt pptx rtf odt ods epub".split(
    " ",
  ),
);
export function canOpenWindowsFile(path: string) {
  const name = path.split("/").pop()!;
  const dot = name.lastIndexOf(".");
  return dot > 0 && (canOpenMedia(name) || documents.has(name.slice(dot + 1).toLowerCase()));
}

const regular =
  inspect +
  `
  if ($item.PSIsContainer) { throw 'Not a regular file' }
`;
const scripts = {
  open:
    regular +
    `
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.UseShellExecute = $true
    $start.FileName = $item.FullName
    $start.Verb = 'open'
    [void][Diagnostics.Process]::Start($start)`,
  chooseApp:
    regular +
    `
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OpenWith {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct OPENASINFO { public string path; public string fileClass; public uint flags; }
  [DllImport("shell32.dll", ExactSpelling=true)]
  static extern int SHOpenWithDialog(IntPtr owner,ref OPENASINFO info);
  public static void Show(string path) {
    const uint OAIF_EXEC = 4;
    var info = new OPENASINFO { path=path, flags=OAIF_EXEC };
    int hr = SHOpenWithDialog(IntPtr.Zero,ref info);
    if (hr != unchecked((int)0x800704C7)) Marshal.ThrowExceptionForHR(hr);
  }
}
'@
    [OpenWith]::Show($item.FullName)`,
  inspect:
    inspect +
    `
    $stamp = '{0}:{1}:{2}:{3}' -f $item.CreationTimeUtc.Ticks,$item.LastWriteTimeUtc.Ticks,$item.Length,$item.Attributes`,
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
    if (!(Test-Path -LiteralPath $root)) { throw 'Missing file or directory' }
    Start-Process -FilePath ($env:SystemRoot + '\\explorer.exe') -ArgumentList ('/select, ' + [char]34 + $root + [char]34)`,
};
export function commandPrefix(path: string, relative: string) {
  if (relative) for (const part of relative.split("/")) checkWindowsName(part);
  if (
    !absoluteFolder(path, true) ||
    path.includes('"') ||
    path.includes("\uFFFD") ||
    hostPath(path, true).split("/").includes("..")
  )
    throw Error("Invalid Windows path");
  return (
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $root=" +
    windowsLiteral(path.split("/").join("\\")) +
    "; $relative=" +
    windowsLiteral(relative) +
    "; "
  );
}
export function windowsCommand(action: keyof typeof scripts, path: string, relative = "") {
  if ((action === "open" || action === "chooseApp") && !canOpenWindowsFile(relative))
    throw Error("Unsupported file type");
  if ((action === "removeFile" || action === "size") && !relative) throw Error("Missing file");
  return commandPrefix(path, relative) + scripts[action];
}
export async function windowsAction(action: keyof typeof scripts, path: string, relative = "") {
  const command = windowsCommand(action, path, relative);
  return runWindows(
    command,
    action,
    action === "chooseApp" ? 300000 : action === "scan" ? 60000 : 10000,
  );
}
export function powershellArgs(command: string) {
  return ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-Command", command];
}
async function runWindows(command: string, action: string, timeoutMs: number) {
  const out = await run("powershell.exe", powershellArgs(command), { timeoutMs });
  if (out.code !== 0) throw Error(out.stderr || action + " failed");
  return out.stdout;
}

// 目录复制不跟随重解析点，也不把子仓库带入新目录。先检查整棵目录树再创建目标。
const duplicate = `
  if (!$item.PSIsContainer) {
    [IO.File]::Copy($item.FullName,$dest,$false)
  } else {
    $queue = New-Object 'System.Collections.Generic.Queue[System.IO.DirectoryInfo]'
    $entries = New-Object 'System.Collections.Generic.List[System.IO.FileSystemInfo]'
    $queue.Enqueue($item)
    while ($queue.Count) {
      foreach ($entry in $queue.Dequeue().GetFileSystemInfos()) {
        if ($entry.Name -eq '.git' -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Nested repository or unsupported link' }
        $entries.Add($entry)
        if ($entry -is [IO.DirectoryInfo]) { $queue.Enqueue($entry) }
      }
    }
    [void][IO.Directory]::CreateDirectory($dest)
    foreach ($entry in $entries) {
      $target = $dest + $entry.FullName.Substring($item.FullName.Length)
      if ($entry -is [IO.DirectoryInfo]) { [void][IO.Directory]::CreateDirectory($target) }
      else { [IO.File]::Copy($entry.FullName,$target,$false) }
    }
  }`;

type FileChange = { action: Operation; to: string; stamp: string };
export function windowsFileCommand(
  root: string,
  path: string,
  folder: boolean,
  change?: FileChange,
) {
  const command =
    commandPrefix(root, path) +
    (change?.action === "Move to Trash…" ? recycleSetup : "") +
    scripts.inspect +
    "\nif ($item.PSIsContainer -ne " +
    (folder ? "$true" : "$false") +
    ") { throw 'File type changed' }\n";
  if (!change) return command + "$stamp";
  const { action, to, stamp } = change;
  const verify =
    "if ($stamp -cne " + windowsLiteral(stamp) + ") { throw 'File changed on disk. Try again.' }\n";
  if (action === "Move to Trash…") {
    if (!path || !stamp || to || hostPath(root, true).startsWith("//"))
      throw Error("Recycle Bin unavailable");
    return command + verify + "[Recycle]::Move($item.FullName)";
  }
  const create = action === "New File…" || action === "New Folder…";
  const name = to.split("/").pop()!;
  checkWindowsName(name);
  const parent = create ? path : path.slice(0, Math.max(0, path.lastIndexOf("/")));
  if (!stamp || (create ? !folder : !path) || to !== (parent ? parent + "/" : "") + name)
    throw Error("Invalid file operation");
  let operation: string;
  switch (action) {
    case "New File…":
      operation = "[IO.File]::Open($dest,[IO.FileMode]::CreateNew).Dispose()";
      break;
    case "New Folder…":
      operation = "[void][IO.Directory]::CreateDirectory($dest)";
      break;
    case "Rename…":
      operation = "$item.MoveTo($dest)";
      break;
    case "Duplicate…":
      operation = duplicate;
      break;
    default:
      throw Error("Invalid file operation");
  }
  return (
    command +
    verify +
    "$dest = [IO.Path]::Combine(" +
    (create ? "$item.FullName" : "[IO.Path]::GetDirectoryName($item.FullName)") +
    "," +
    windowsLiteral(name) +
    ")\nif (Test-Path -LiteralPath $dest) { throw 'File already exists' }\n" +
    operation
  );
}
export async function windowsFile(
  root: string,
  path: string,
  folder: boolean,
  change?: FileChange,
) {
  return (
    await runWindows(windowsFileCommand(root, path, folder, change), "File operation", 30000)
  ).trim();
}
