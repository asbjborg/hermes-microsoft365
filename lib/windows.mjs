import { execFile, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { SetupError } from './config.mjs';

// Fixed PowerShell source only. Pass payloads over standard input, never argv.
function windows(command, bytes, timeout) {
  if (process.platform !== 'win32') throw new SetupError('Live access requires Windows.');
  const result = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-STA', '-Command',
      "$ErrorActionPreference='Stop';" + command],
    { input: bytes.toString('base64'), windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new SetupError('Windows could not complete the local operation. Check PowerShell and your Windows profile.');
  return result.stdout.toString('ascii').trim();
}

const readBytes = '$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd());';

export function protect(text) {
  return windows(readBytes + 'Add-Type -AssemblyName System.Security;' +
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$null,"CurrentUser"))',
    Buffer.from(text), 12000);
}

export function unprotect(encrypted) {
  const output = windows(readBytes + 'Add-Type -AssemblyName System.Security;' +
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,"CurrentUser"))',
    Buffer.from(encrypted, 'base64'), 12000);
  return Buffer.from(output, 'base64').toString('utf8');
}

const review = readBytes + String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# The hidden PowerShell host can leave the first form hidden even after Shown.
Add-Type -TypeDefinition '
using System;
using System.Runtime.InteropServices;
public static class HermesDialog {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
}'
[Windows.Forms.Application]::EnableVisualStyles()
$request = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
$form = New-Object Windows.Forms.Form
$form.Text = $request.caption
$form.ClientSize = New-Object Drawing.Size(720,550)
$form.MinimumSize = New-Object Drawing.Size(560,440)
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true
$form.Font = New-Object Drawing.Font('Segoe UI',11)
$title = New-Object Windows.Forms.Label
$title.SetBounds(18,15,682,74)
$title.Text = $request.title
$title.Anchor = 'Top,Left,Right'
$form.Controls.Add($title)
$details = New-Object Windows.Forms.TextBox
$details.Multiline = $true
$details.ReadOnly = $true
$details.ScrollBars = 'Vertical'
$details.Font = New-Object Drawing.Font('Consolas',10)
$details.SetBounds(18,92,682,388)
$details.Anchor = 'Top,Bottom,Left,Right'
$details.Text = $request.details
$form.Controls.Add($details)
if ($request.registration) {
  $form.MinimumSize = $form.Size
  $details.Anchor = 'Top,Left,Right'
  $details.Height = 130
  $inputs = @()
  foreach ($label in @('Directory (tenant) ID', 'Application (client) ID')) {
    $y = 244 + 90 * $inputs.Count
    $name = New-Object Windows.Forms.Label
    $name.SetBounds(18,$y,510,28)
    $name.Text = $label
    $field = New-Object Windows.Forms.TextBox
    $field.SetBounds(18,($y+30),510,32)
    $field.MaxLength = 36
    $inputs += $field
    $form.Controls.AddRange(@($name,$field))
  }
}
$cancel = New-Object Windows.Forms.Button
$cancel.Text = 'Cancel'
$cancel.DialogResult = 'Cancel'
$cancel.SetBounds(388,496,120,36)
$cancel.Anchor = 'Bottom,Right'
$form.CancelButton = $cancel
$form.Controls.Add($cancel)
$approve = New-Object Windows.Forms.Button
$approve.Text = $request.button
$approve.DialogResult = 'Yes'
$approve.SetBounds(520,496,180,36)
$approve.Anchor = 'Bottom,Right'
$form.Controls.Add($approve)
$form.ActiveControl = $cancel
$form.Add_Shown({
  [void][HermesDialog]::ShowWindow($form.Handle, 5)
  $form.Activate()
  $form.Refresh()
  if (-not [HermesDialog]::IsWindowVisible($form.Handle)) {
    $form.Close()
    return
  }
  [Console]::WriteLine('visible')
  [Console]::Out.Flush()
})
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 90000
if ($request.displayOnly) {
  $cancel.Visible = $false
  $form.ActiveControl = $approve
  $timer.Interval = 20000
}
$timer.Add_Tick({ $form.Close() })
$timer.Start()
try {
  if ($form.ShowDialog() -eq 'Yes') {
    if ($request.registration) {
      [Console]::Write((@{ tenantId=$inputs[0].Text.Trim(); clientId=$inputs[1].Text.Trim() } | ConvertTo-Json -Compress))
    } else { [Console]::Write('approved') }
  }
} finally {
  $timer.Dispose()
  $form.Dispose()
}
`;

export function showReview(request, signal) {
  if (process.platform !== 'win32') throw new SetupError('Local review requires Windows.');
  if (request.details.length > 30000) throw new SetupError('Request too large for safe review. Shorten it.');
  return new Promise((resolve, reject) => {
    const fail = () => reject(new SetupError('Windows could not display the local dialog or the request was cancelled.'));
    const child = execFile(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', "$ErrorActionPreference='Stop';" + review],
      { signal, windowsHide: true, timeout: 100000 }, (error, output) => {
        if (error || !output.startsWith('visible')) fail();
        else {
          const response = output.slice('visible'.length).trim();
          if (request.registration && response) {
            try { resolve(JSON.parse(response)); } catch { fail(); }
          } else resolve(response === 'approved');
        }
      });
    // A private display needs no decision. A write or sign-in still waits for approval.
    let output = '';
    const startup = setTimeout(() => {
      child.kill();
      fail();
    }, 10000);
    child.once('close', () => clearTimeout(startup));
    child.stdout.on('data', chunk => {
      output += chunk;
      if (!output.startsWith('visible')) return;
      clearTimeout(startup);
      if (request.displayOnly === true) resolve(true);
    });
    child.stdin.on('error', fail);
    child.stdin.end(Buffer.from(JSON.stringify(request)).toString('base64'));
  });
}

export function openMicrosoft(url) {
  const parsed = new URL(url);
  if (url !== 'https://www.microsoft.com/devicelogin' &&
      (parsed.origin !== 'https://login.microsoftonline.com' || parsed.username || parsed.password ||
       !/^\/[a-f0-9-]{36}\/oauth2\/v2\.0\/authorize$/i.test(parsed.pathname))) {
    throw new SetupError('Unexpected Microsoft sign-in destination.');
  }
  windows(readBytes + '$info=New-Object Diagnostics.ProcessStartInfo;' +
    '$info.UseShellExecute=$true;$info.FileName=[Text.Encoding]::UTF8.GetString($bytes);' +
    '[void][Diagnostics.Process]::Start($info)', Buffer.from(parsed.href), 10000);
}

export function authorize(operation, args, account, signal) {
  return showReview({
    caption: 'Hermes Microsoft 365 | Live request',
    title: operation.label + '\r\nAccount: ' + account + '\r\nReview the complete request. Text below can come from untrusted sources.',
    details: JSON.stringify({ operation: operation.name, arguments: args }, null, 2).replaceAll('\n', '\r\n'),
    button: { send: 'Send / notify once', delete: 'Delete once', write: 'Apply once' }[operation.risk]
  }, signal);
}

export function demoReview() {
  return showReview({
    caption: 'Hermes Microsoft 365 | Offline demo',
    title: 'DEMO · Save a reply draft\r\nAccount: demo@example.invalid\r\nBoth buttons close the example. Nothing will be saved or sent.',
    details: JSON.stringify({
      operation: 'create-reply-draft',
      arguments: { messageId: 'm1', body: { comment: 'Please use the blue cover for Harbor.' } }
    }, null, 2).replaceAll('\n', '\r\n'),
    button: 'Approve example'
  }, AbortSignal.timeout(100000));
}
