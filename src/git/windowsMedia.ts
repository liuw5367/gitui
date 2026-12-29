import { fullObjectId } from "./parse";
import { absoluteFolder, hostPath } from "../platform";
import { checkWindowsName, commandPrefix, windowsCommand, windowsLiteral } from "../windows";

// PowerShell 文本管道会改变任意二进制数据。直接读取 Git 的原始 stdout，
// 使用已解析的完整对象名，工作目录单独传给进程，拒绝仓库内的同名可执行文件。
function blobSource(oid: string, git?: string) {
  if (!fullObjectId(oid)) throw Error("Invalid blob");
  return `
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = ${git ? windowsLiteral(git) : "(Get-Command git.exe -CommandType Application | Select-Object -First 1).Source"}
    $start.WorkingDirectory = $root
    $start.Arguments = '--no-replace-objects cat-file blob ${oid}'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $git = [Diagnostics.Process]::Start($start)
    try {
      $git.StandardOutput.BaseStream.CopyTo($stream)
      $git.WaitForExit()
      if ($git.ExitCode -ne 0) { throw 'Cannot read Git object' }
    } finally {
      if (!$git.HasExited) { $git.Kill() }
      $git.Dispose()
    }`;
}

// 只解码第一帧，沿用 macOS 的原图像素、输入字节和预览 PNG 上限。
// OnDemand 让尺寸检查先于缩放和 PNG 编码，解码期间保持源流打开。
const decode = `
  $size = $stream.Length
  if (!$size) { @{size=0;message='Empty file'} | ConvertTo-Json -Compress; return }
  $stream.Position = 0
  Add-Type -AssemblyName PresentationCore
  try {
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($stream,
      [System.Windows.Media.Imaging.BitmapCreateOptions]::IgnoreColorProfile,
      [System.Windows.Media.Imaging.BitmapCacheOption]::OnDemand)
    $frame = $decoder.Frames[0]
    $width = $frame.PixelWidth
    $height = $frame.PixelHeight
    if ($width -le 0 -or $height -le 0 -or $width -gt 16384 -or $height -gt 16384 -or $width*$height -gt 12000000) {
      @{size=$size;message='Image dimensions exceed preview limit'} | ConvertTo-Json -Compress; return
    }
    $format = $decoder.CodecInfo.FileExtensions.Split(',')[0].TrimStart('.').ToUpperInvariant()
    $long = [Math]::Max($width,$height)
    $reduced = $limit -gt 0 -and $long -gt $limit
    if ($reduced) {
      $scale = $limit / $long
      $transform = [System.Windows.Media.ScaleTransform]::new($scale,$scale)
      $scaled = [System.Windows.Media.Imaging.TransformedBitmap]::new($frame,$transform)
      $frame = [System.Windows.Media.Imaging.BitmapFrame]::Create($scaled)
    }
    $png = New-Object IO.MemoryStream
    try {
      $encoder = [System.Windows.Media.Imaging.PngBitmapEncoder]::new()
      $encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Media.Imaging.BitmapSource]$frame))
      $encoder.Save($png)
      if ($png.Length -gt 8MB) {
        @{size=$size;message='Cannot render within preview limit'} | ConvertTo-Json -Compress; return
      }
      @{size=$size;width=$width;height=$height;format=$format;reduced=$reduced;base64=[Convert]::ToBase64String($png.ToArray())} | ConvertTo-Json -Compress
    } finally { $png.Dispose() }
  } catch { @{size=$size;message='Invalid image'} | ConvertTo-Json -Compress }`;

export function windowsImage(
  root: string,
  path: string,
  oid: string,
  mode: "pair" | "fit" | "image",
  git?: string,
) {
  const limit = mode === "pair" ? 512 : mode === "fit" ? 1024 : 0;
  // Git 对象大小在调用前由 cat-file -s 检查。工作区文件在同一只读句柄上检查与解码。
  const source = oid
    ? commandPrefix(root, "") + "$stream = New-Object IO.MemoryStream"
    : windowsCommand("inspect", root, path) +
      `
    if ($item.PSIsContainer) { @{message='Not a regular file'} | ConvertTo-Json -Compress; return }
    $stream = [IO.File]::OpenRead($item.FullName)`;
  return (
    source +
    `
  try {
    ${oid ? blobSource(oid, git) : ""}
    if ($stream.Length -gt 4MB) {
      @{size=$stream.Length;message='Image exceeds 4 MiB'} | ConvertTo-Json -Compress; return
    }
    $limit = ${limit}
    ${decode}
  } finally { $stream.Dispose() }`
  );
}

// 导出先写同目录的独占临时文件。Git 成功退出后再移动到新路径，
// File.Move 拒绝覆盖，避免保存对话框关闭后出现的同名文件被替换。
export function windowsExport(root: string, oid: string, name: string, dest: string, git?: string) {
  checkWindowsName(name);
  const path = hostPath(dest, true);
  if (dest) {
    if (!absoluteFolder(path, true)) throw Error("Invalid export path");
    const unc = path.startsWith("//");
    const parts = path.split("/").slice(unc ? 2 : 1);
    if (unc && parts.length < 3) throw Error("Invalid export path");
    for (const part of parts) checkWindowsName(part);
  }
  return (
    commandPrefix(root, name) +
    `
    $dest = ${windowsLiteral(path.split("/").join("\\"))}
    $temporary = !$dest
    if ($temporary) {
      $folder = [IO.Path]::Combine([IO.Path]::GetTempPath(),'gitui-' + [Guid]::NewGuid().ToString('N'))
      [void][IO.Directory]::CreateDirectory($folder)
      $dest = [IO.Path]::Combine($folder,$relative)
    } else {
      $folder = [IO.Path]::GetDirectoryName($dest)
      $parent = Get-Item -LiteralPath $folder -Force
      while ($parent) {
        if ($parent.Name -eq '.git' -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
          throw 'Invalid export path'
        }
        $parent = $parent.Parent
      }
      if (Test-Path -LiteralPath $dest) { throw 'File already exists. Choose a new file name.' }
    }
    $partial = [IO.Path]::Combine($folder,'.gitui-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    $created = $false
    try {
      $stream = [IO.File]::Open($partial,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      $created = $true
      try {
        ${blobSource(oid, git)}
      } finally { $stream.Dispose() }
      [IO.File]::Move($partial,$dest)
      $created = $false
      if ($temporary) { [IO.File]::SetAttributes($dest,[IO.FileAttributes]::ReadOnly) }
      ConvertTo-Json -Compress -InputObject $dest
    } finally {
      if ($created) { [IO.File]::Delete($partial) }
      if ($temporary -and ![IO.File]::Exists($dest)) { [IO.Directory]::Delete($folder) }
    }`
  );
}
