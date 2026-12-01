# Presses keys, as a real keyboard would, in the VS Code window whose title contains $TitlePart.
# Used by suite.ts to check keybindings end to end (Windows only). $Keys is a comma-separated list
# of shift and tab, each pressed and released in turn.
# Prints one word: pressed, no-window or not-foreground. Keys are only sent when that window is in
# the foreground, so nothing reaches another application.
param([string]$Keys = 'shift,shift', [string]$TitlePart = 'fixture-workspace')

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class SeKeyboard {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
}
"@

$process = Get-Process Code -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowTitle -like "*$TitlePart*" } |
  Select-Object -First 1
if (-not $process) { Write-Output 'no-window'; exit 0 }

$window = $process.MainWindowHandle
if ([SeKeyboard]::GetForegroundWindow() -ne $window) {
  # Minimize, then restore: lets the window take the foreground. Only when needed, because losing
  # focus closes an open QuickPick.
  [SeKeyboard]::ShowWindow($window, 6) | Out-Null
  [SeKeyboard]::ShowWindow($window, 9) | Out-Null
  [SeKeyboard]::SetForegroundWindow($window) | Out-Null
  Start-Sleep -Milliseconds 500
}
if ([SeKeyboard]::GetForegroundWindow() -ne $window) { Write-Output 'not-foreground'; exit 0 }

$codes = @{ shift = @(0x10, 0x2A); tab = @(0x09, 0x0F) }  # virtual key, scan code
$KEYEVENTF_KEYUP = 2
foreach ($key in $Keys.Split(',')) {
  $vk, $scan = $codes[$key.Trim()]
  [SeKeyboard]::keybd_event($vk, $scan, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [SeKeyboard]::keybd_event($vk, $scan, $KEYEVENTF_KEYUP, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
}
Write-Output 'pressed'
