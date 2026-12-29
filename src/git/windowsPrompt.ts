// Git 负责依次调用已有助手。只有 get 需要读标准输入，store/erase 直接返回。
// 系统 PowerShell 从 Git 管道读取字段，界面输入仅通过该管道返回，不传给应用。
const dialog = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$form=$null
$timer=$null
try {
  $fields=@{}
  while ($line=[Console]::ReadLine()) {
    $i=$line.IndexOf('=')
    if ($i -gt 0) { $fields[$line.Substring(0,$i)]=$line.Substring($i+1) }
  }
  $server=$fields.host
  $scheme=$fields.protocol
  if ($scheme -notin 'https','http' -or !$server -or $server.Contains('@')) { return }
  foreach ($c in $server.ToCharArray()) {
    if ([char]::IsControl($c) -or [char]::IsWhiteSpace($c)) { throw 'Invalid host' }
  }
  Add-Type -AssemblyName System.Windows.Forms,System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()
  $zh=[Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'zh'
  $form=New-Object System.Windows.Forms.Form
  $form.Text='Git'
  $form.StartPosition='CenterScreen'
  $form.FormBorderStyle='FixedDialog'
  $form.MaximizeBox=$form.MinimizeBox=$false
  $form.ClientSize=[Drawing.Size]::new(460,228)
  function label($text,$y) {
    $caption=New-Object System.Windows.Forms.Label
    $caption.UseMnemonic=$false
    $caption.Text=$text
    $caption.SetBounds(16,$y,428,22)
    $form.Controls.Add($caption)
  }
  $address=$scheme+'://'+$server
  if ([Windows.Forms.TextRenderer]::MeasureText($address,$form.Font).Width -gt 426) { throw 'Host too long' }
  label $address 12
  if ($scheme -eq 'http') { label $(if ($zh) {'未加密连接'} else {'Unencrypted connection'}) 34 }
  label $(if ($zh) {'用户名'} else {'Username'}) 58
  label $(if ($zh) {'密码或访问令牌'} else {'Password or access token'}) 116
  $user=New-Object System.Windows.Forms.TextBox
  $user.SetBounds(16,80,428,26)
  $user.Text=$fields.username
  $user.ReadOnly=!!$fields.username
  $secret=New-Object System.Windows.Forms.TextBox
  $secret.SetBounds(16,138,428,26)
  $secret.Enabled=!$fields.password
  $secret.UseSystemPasswordChar=$true
  $ok=New-Object System.Windows.Forms.Button
  $ok.Text=if ($zh) {'登录'} else {'Sign in'}
  $ok.SetBounds(344,182,100,30)
  $ok.DialogResult='OK'
  $cancel=New-Object System.Windows.Forms.Button
  $cancel.Text=if ($zh) {'取消'} else {'Cancel'}
  $cancel.SetBounds(234,182,100,30)
  $cancel.DialogResult='Cancel'
  $form.Controls.AddRange(@($user,$secret,$ok,$cancel))
  $form.AcceptButton=$ok
  $form.CancelButton=$cancel
  if ($user.ReadOnly) { $form.ActiveControl=$secret }
  $timer=New-Object System.Windows.Forms.Timer
  $timer.Interval=90000
  $timer.Add_Tick({$form.Close()})
  $timer.Start()
  if ($form.ShowDialog() -ne 'OK') { throw 'Cancelled' }
  $answer=if ($fields.password) { $fields.password } else { $secret.Text }
  foreach ($value in @($user.Text,$answer)) {
    if (!$value -or $value.IndexOfAny([char[]]@(0,10,13)) -ge 0) { throw 'Invalid input' }
  }
  [Console]::WriteLine('username='+$user.Text)
  [Console]::WriteLine('password='+$answer)
} catch {
  [Console]::WriteLine('quit=true')
} finally {
  if ($timer) { $timer.Dispose() }
  if ($form) { $form.Dispose() }
}`;

// Git for Windows 通过 sh 启动 helper。脚本固定，不将主机、用户名或口令拼到命令中。
export const windowsPromptHelper =
  '!f() { test "$1" = get || return 0; "${SYSTEMROOT:-$SystemRoot}/System32/WindowsPowerShell/v1.0/powershell.exe" -NoLogo -NoProfile -NonInteractive -STA -Command ' +
  "'" +
  dialog.replaceAll("'", "'\\''") +
  "'; }; f";
