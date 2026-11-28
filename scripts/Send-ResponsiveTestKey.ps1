param([int]$BrowserId, [ValidateSet('focus','pin','reset','in','out','fullscreen')] [string]$Action)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ResponsiveTestWindow {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@
$shell = New-Object -ComObject WScript.Shell
[uint32]$foregroundProcess = 0
for ($attempt = 0; $attempt -lt 5; $attempt++) {
  [void]$shell.AppActivate($BrowserId)
  $window = (Get-Process -Id $BrowserId).MainWindowHandle
  $callerThread = [ResponsiveTestWindow]::GetCurrentThreadId()
  $foregroundThread = [ResponsiveTestWindow]::GetWindowThreadProcessId([ResponsiveTestWindow]::GetForegroundWindow(), [ref]$foregroundProcess)
  $attached = [ResponsiveTestWindow]::AttachThreadInput($callerThread, $foregroundThread, $true)
  try { [void][ResponsiveTestWindow]::SetForegroundWindow($window) }
  finally { if ($attached) { [void][ResponsiveTestWindow]::AttachThreadInput($callerThread, $foregroundThread, $false) } }
  Start-Sleep -Milliseconds 200
  [void][ResponsiveTestWindow]::GetWindowThreadProcessId([ResponsiveTestWindow]::GetForegroundWindow(), [ref]$foregroundProcess)
  if ($foregroundProcess -eq $BrowserId) { break }
}
if ($foregroundProcess -ne $BrowserId) { throw "QA Chrome is not the foreground window" }
if ($Action -eq 'pin') {
  if (-not [ResponsiveTestWindow]::SetWindowPos($window, [IntPtr](-1), 0, 0, 0, 0, 3)) { throw "Could not pin QA Chrome" }
  return
}
if ($Action -eq 'focus') { return }
$keys = @{reset='^0'; in='^{ADD}'; out='^{SUBTRACT}'; fullscreen='{F11}'}
[System.Windows.Forms.SendKeys]::SendWait($keys[$Action])
