param([int]$BrowserId, [string]$ResultFile, [switch]$Once, [switch]$TrackFocus)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PlaybackWindow {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [StructLayout(LayoutKind.Sequential)] struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
  public static int VisiblePoints(IntPtr window) {
    Rect rect;
    if (window == IntPtr.Zero || !GetWindowRect(window, out rect)) return -1;
    int hits = 0;
    foreach (int x in new int[]{1,2,3}) foreach (int y in new int[]{1,2,3}) {
      Point point = new Point {x = rect.left + x*(rect.right-rect.left)/4, y = rect.top + y*(rect.bottom-rect.top)/4};
      if (GetAncestor(WindowFromPoint(point), 2) == window) hits++;
    }
    return hits;
  }
  [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size; public uint tick; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);
  public static double IdleSeconds() {
    var item = new LastInput {size = 8};
    return GetLastInputInfo(ref item) ? unchecked((uint)Environment.TickCount - item.tick) / 1000.0 : -1;
  }
}
"@
$browser = Get-Process -Id $BrowserId
if ($TrackFocus) {
  # Keep the file open with reader sharing. This sampler must run independently
  # of slow or unavailable GPU counters and never activates the window.
  $stream = [IO.File]::Open($ResultFile, 'CreateNew', 'Write', 'ReadWrite')
  $writer = [IO.StreamWriter]::new($stream)
  $writer.AutoFlush = $true
  try {
    while (-not $browser.HasExited) {
      [uint32]$inputPid = 0
      [void][PlaybackWindow]::GetWindowThreadProcessId([PlaybackWindow]::GetForegroundWindow(), [ref]$inputPid)
      $focusRow = [ordered]@{ utc = [DateTime]::UtcNow.ToString('o'); foreground = $inputPid -eq $BrowserId
        exposed = [PlaybackWindow]::VisiblePoints($browser.MainWindowHandle) }
      $writer.WriteLine(($focusRow | ConvertTo-Json -Compress))
      Start-Sleep -Milliseconds 250
    }
  } finally { $writer.Dispose() }
  return
}
$gpuProcess = Get-CimInstance Win32_Process -Filter "ParentProcessId=$BrowserId" |
  Where-Object { $_.CommandLine -like '*--type=gpu-process*' } | Select-Object -First 1
while (-not $browser.HasExited) {
  [uint32]$foregroundId = 0
  [void][PlaybackWindow]::GetWindowThreadProcessId([PlaybackWindow]::GetForegroundWindow(), [ref]$foregroundId)
  $owner = (Get-Process -Id $foregroundId -ErrorAction SilentlyContinue).ProcessName
  $foregroundGroup = if ($foregroundId -eq $BrowserId) { 'test-chrome' }
    elseif ($owner -eq 'chrome') { 'other-chrome' }
    elseif ($owner -eq 'Codex') { 'codex' }
    else { 'other' }
  $sample = [ordered]@{
    utc = [DateTime]::UtcNow.ToString('o')
    foreground = $foregroundId -eq $BrowserId
    foregroundGroup = $foregroundGroup
    exposedPointsOfNine = [PlaybackWindow]::VisiblePoints($browser.MainWindowHandle)
    desktopIdleSeconds = [PlaybackWindow]::IdleSeconds()
    power = [Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()
    battery = [Windows.Forms.SystemInformation]::PowerStatus.BatteryLifePercent
    gpu3dPercent = $null
  }
  if ($gpuProcess) {
    $engines = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE 'pid_$($gpuProcess.ProcessId)_%'" -ErrorAction SilentlyContinue |
      Where-Object Name -like '*engtype_3D')
    if ($engines.Count) { $sample.gpu3dPercent = ($engines | Measure-Object UtilizationPercentage -Maximum).Maximum }
  }
  ($sample | ConvertTo-Json -Compress) | Add-Content -LiteralPath $ResultFile -Encoding utf8
  if ($Once) { break }
  Start-Sleep -Seconds 10
}
