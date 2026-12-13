# Capture only the test process's own HWND. Never copy the runner desktop.
param([int]$ProcessId, [string]$Destination, [string]$Expected)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TestWindow {
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
}
'@
$window = (Get-Process -Id $ProcessId).MainWindowHandle
if ($window -eq 0) { throw 'No visible native workspace' }
$root = [System.Windows.Automation.AutomationElement]::FromHandle($window)
$condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty, $Expected)
$found = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
if (!$found) { throw "Missing UI Automation element $Expected" }
$rect = $root.Current.BoundingRectangle
$bitmap = New-Object System.Drawing.Bitmap([int]$rect.Width, [int]$rect.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$dc = $graphics.GetHdc()
try {
    if (![TestWindow]::PrintWindow($window, $dc, 2)) { throw 'Window capture failed' }
} finally {
    $graphics.ReleaseHdc($dc)
    $graphics.Dispose()
}
$bitmap.Save($Destination, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
