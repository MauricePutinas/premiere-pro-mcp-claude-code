<#
  Removes the Premiere MCP Bridge CEP panel for the current user.
  Leaves PlayerDebugMode untouched unless -DisableDebugMode is passed.

  Run: powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1
#>
[CmdletBinding()]
param(
  [string]$CsxsVersion = "12",
  [switch]$DisableDebugMode
)

$ErrorActionPreference = "Stop"
$bundleId = "com.mp.premiere.mcp"
$dest = Join-Path $env:APPDATA "Adobe\CEP\extensions\$bundleId"

Write-Host "== Premiere MCP Bridge uninstaller ==" -ForegroundColor Cyan

if (Test-Path $dest) {
  Remove-Item -Path $dest -Recurse -Force
  Write-Host "Removed: $dest" -ForegroundColor Green
} else {
  Write-Host "Not installed at: $dest"
}

if ($DisableDebugMode) {
  $regKey = "HKCU:\Software\Adobe\CSXS.$CsxsVersion"
  if (Test-Path $regKey) {
    Remove-ItemProperty -Path $regKey -Name "PlayerDebugMode" -ErrorAction SilentlyContinue
    Write-Host "PlayerDebugMode removed from $regKey"
  }
}

Write-Host "Restart Premiere Pro for the change to take effect."
