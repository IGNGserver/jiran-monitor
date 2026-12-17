# Capture only the test process's own HWND. Never copy the runner desktop.
param([int]$ProcessId, [string]$Destination, [string]$Expected, [string]$Reading)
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
$condition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::NameProperty, $Expected)
$found = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
if (!$found) { throw "Missing UI Automation element $Expected" }
if ($Reading) {
    $record = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'record')
    $rows = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $record)
    if (!($rows | Where-Object { !$_.Current.IsOffscreen -and $_.Current.Name.Contains($Reading) })) {
        throw "Missing visible list item $Reading"
    }
}
$screen = [System.IO.Path]::GetFileNameWithoutExtension($Destination)
if ($screen -in @('devices', 'devices-refreshed')) {
    $models = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'device-models')
    $group = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $models)
    if (!$group) { throw 'Missing tool model disclosure' }
    $pattern = $group.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($screen -eq 'devices') {
        if ($pattern.Current.ExpandCollapseState -ne 'Collapsed') { throw 'Expected a collapsed model list' }
        $pattern.Expand()
        Start-Sleep -Milliseconds 400
    }
    if ($pattern.Current.ExpandCollapseState -ne 'Expanded') { throw 'Lost expanded tool models' }
}
$rect = $root.Current.BoundingRectangle
$bitmap = [System.Drawing.Bitmap]::new([int]$rect.Width, [int]$rect.Height)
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

# Use UI Automation inside the sample window. The fixture never accesses the
# desktop settings store or the Windows startup registration.
if ([System.IO.Path]::GetFileNameWithoutExtension($Destination) -eq 'settings') {
    $id = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'startAtLogin')
    $toggle = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $id)
    if (!$toggle) { throw 'Missing native startup switch' }
    $toggle.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
}
