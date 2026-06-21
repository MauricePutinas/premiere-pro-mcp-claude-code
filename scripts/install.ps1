<#
  Installs the Premiere MCP Bridge CEP panel for the CURRENT USER (no admin needed)
  and enables unsigned CEP extensions for Premiere Pro 2025 (CEP 12 / CSXS.12).

  Run:  powershell -ExecutionPolicy Bypass -File scripts\install.ps1
  Then: restart Premiere Pro and open Window > Extensions > Premiere MCP Bridge.
#>
[CmdletBinding()]
param(
  [string]$CsxsVersion = "12",
  [switch]$VerboseLog
)

$ErrorActionPreference = "Stop"
$bundleId = "com.mp.premiere.mcp"
$source = Join-Path (Split-Path $PSScriptRoot -Parent) "bridge-extension\$bundleId"
$destRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$dest = Join-Path $destRoot $bundleId
$regKey = "HKCU:\Software\Adobe\CSXS.$CsxsVersion"

Write-Host "== Premiere MCP Bridge installer ==" -ForegroundColor Cyan

if (-not (Test-Path $source)) { throw "Bridge extension source not found: $source" }

# 1) Enable unsigned/dev extensions (PlayerDebugMode = "1", REG_SZ)
Write-Host "[1/3] Enabling unsigned CEP extensions ($regKey\PlayerDebugMode = 1)..."
if (-not (Test-Path $regKey)) { New-Item -Path $regKey -Force | Out-Null }
New-ItemProperty -Path $regKey -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
if ($VerboseLog) {
  New-ItemProperty -Path $regKey -Name "LogLevel" -Value 6 -PropertyType DWord -Force | Out-Null
  Write-Host "      LogLevel set to 6 (verbose). CEP logs land in %TEMP%."
}

# 2) Create the per-user extensions folder
Write-Host "[2/3] Ensuring extensions folder: $destRoot"
if (-not (Test-Path $destRoot)) { New-Item -Path $destRoot -ItemType Directory -Force | Out-Null }

# 3) Copy the bundle (clean replace)
Write-Host "[3/3] Installing panel to: $dest"
if (Test-Path $dest) { Remove-Item -Path $dest -Recurse -Force }
Copy-Item -Path $source -Destination $dest -Recurse -Force

Write-Host ""
Write-Host "Done." -ForegroundColor Green
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Fully quit Adobe Premiere Pro if it is running."
Write-Host "  2. Start Premiere Pro."
Write-Host "  3. Open: Window > Extensions > Premiere MCP Bridge"
Write-Host "  4. The panel auto-starts a bridge server on 127.0.0.1:3030."
Write-Host "  5. Verify from the MCP server with the 'premiere_status' tool."
