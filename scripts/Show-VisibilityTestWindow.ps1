param([int]$BrowserId, [ValidateSet('partial','full','minimize','restore','unpin')][string]$Action)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class VisibilityWindow {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd, int show);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
}
"@
[void][VisibilityWindow]::SetProcessDPIAware()
$browser = Get-Process -Id $BrowserId
$handle = $browser.MainWindowHandle
if ($browser.ProcessName -ne 'chrome' -or $handle -eq [IntPtr]::Zero) { throw 'Missing dedicated Chrome window' }
if ($Action -eq 'unpin') {
  if (-not [VisibilityWindow]::SetWindowPos($handle,[IntPtr](-2),0,0,0,0,19)) { throw 'Could not unpin test Chrome' }
  return
}
if ($Action -eq 'minimize' -or $Action -eq 'restore') {
  $command = if ($Action -eq 'minimize') { 6 } else { 9 }
  [void][VisibilityWindow]::ShowWindowAsync($handle, $command)
  return
}
$rect = New-Object VisibilityWindow+Rect
if (-not [VisibilityWindow]::GetWindowRect($handle, [ref]$rect)) { throw 'Cannot locate test Chrome' }
$form = New-Object Windows.Forms.Form
try {
  $form.Text = 'VFR visibility QA'
  $form.StartPosition = 'Manual'
  $form.FormBorderStyle = 'None'
  $form.BackColor = [Drawing.Color]::FromArgb(34,48,66)
  $form.Bounds = if ($Action -eq 'full') {
    New-Object Drawing.Rectangle $rect.left,$rect.top,($rect.right-$rect.left),($rect.bottom-$rect.top)
  } else {
    New-Object Drawing.Rectangle ($rect.left+40),($rect.top+80),260,130
  }
  $label = New-Object Windows.Forms.Label
  $label.Text = 'VFR Flight Visualizer - visibility test'
  $label.ForeColor = [Drawing.Color]::White
  $label.Dock = 'Fill'
  $label.TextAlign = 'MiddleCenter'
  $form.Controls.Add($label)
  $form.add_Shown({ $form.Activate(); [Console]::WriteLine('ready') })
  [Windows.Forms.Application]::Run($form)
} finally { $form.Dispose() }
