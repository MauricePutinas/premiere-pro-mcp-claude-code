<#
  Packages the Premiere MCP server + bridge panel into a single installable .mcpb
  (Claude Desktop extension). Output: build\premiere-mcp.mcpb

  Run:  powershell -ExecutionPolicy Bypass -File scripts\build-mcpb.ps1
  Install in Claude Desktop: Einstellungen > Erweiterungen > "Erweiterung installieren" > pick the .mcpb
#>
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"

$root   = Split-Path $PSScriptRoot -Parent
$bundle = Join-Path $root "build\mcpb"
$outDir = Join-Path $root "build"
$mcpb   = Join-Path $outDir "premiere-mcp.mcpb"

Write-Host "== Building Premiere MCP .mcpb ==" -ForegroundColor Cyan

# 1) Compile TypeScript
Write-Host "[1/6] Compiling server (tsc)..."
Push-Location $root
& npm run build | Out-Null
Pop-Location

# 2) Clean bundle dir
Write-Host "[2/6] Preparing bundle dir: $bundle"
if (Test-Path $bundle) { Remove-Item $bundle -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $bundle "server") | Out-Null

# 3) Copy compiled server + the bridge panel
Write-Host "[3/6] Copying server + bridge panel..."
Copy-Item -Path (Join-Path $root "dist\*") -Destination (Join-Path $bundle "server") -Recurse -Force
Copy-Item -Path (Join-Path $root "bridge-extension") -Destination (Join-Path $bundle "bridge-extension") -Recurse -Force
# SFX kit (generate_sfx.py + wavs) - the director needs these at runtime
$assets = Join-Path $root "assets"
if (Test-Path $assets) { Copy-Item -Path $assets -Destination (Join-Path $bundle "assets") -Recurse -Force }

# 4) Production package.json + install prod deps into the bundle
Write-Host "[4/6] Installing production dependencies..."
$pkgSrc = Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$prodPkg = [ordered]@{
  name         = "premiere-mcp"
  version      = $pkgSrc.version
  private      = $true
  type         = "module"
  dependencies = @{}
}
foreach ($d in $pkgSrc.dependencies.PSObject.Properties) { $prodPkg.dependencies[$d.Name] = $d.Value }
($prodPkg | ConvertTo-Json -Depth 5) | Out-File -FilePath (Join-Path $bundle "package.json") -Encoding utf8
Push-Location $bundle
& npm install --omit=dev --no-audit --no-fund --silent | Out-Null
Pop-Location

# 5) Manifest + icon
Write-Host "[5/6] Adding manifest + icon..."
Copy-Item -Path (Join-Path $root "mcpb\manifest.json") -Destination (Join-Path $bundle "manifest.json") -Force
$icon = Join-Path $root "remotion-intro\public\logo.png"
if (Test-Path $icon) { Copy-Item $icon (Join-Path $bundle "icon.png") -Force }
else { Remove-Item (Join-Path $bundle "manifest.json") -Force; ((Get-Content (Join-Path $root "mcpb\manifest.json") -Raw) -replace '"icon": "icon.png",','') | Out-File (Join-Path $bundle "manifest.json") -Encoding utf8 }

# 6) Zip -> .mcpb with FORWARD-SLASH entry names (ZIP spec; Compress-Archive uses
#    backslashes on Windows PowerShell which breaks cross-platform unzip / the loader).
Write-Host "[6/6] Zipping -> $mcpb"
if (Test-Path $mcpb) { Remove-Item $mcpb -Force }
Add-Type -AssemblyName System.IO.Compression | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem | Out-Null
$bundleFull = (Resolve-Path $bundle).Path.TrimEnd('\')
$fs = [System.IO.File]::Open($mcpb, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $bundle -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($bundleFull.Length + 1).Replace('\', '/')
    $entry = $archive.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
    $es = $entry.Open()
    $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
    $es.Write($bytes, 0, $bytes.Length)
    $es.Close()
  }
} finally {
  $archive.Dispose()
  $fs.Close()
}

$size = [math]::Round((Get-Item $mcpb).Length / 1MB, 2)
Write-Host ""
Write-Host "Done -> $mcpb  ($size MB)" -ForegroundColor Green
Write-Host "Install: Claude Desktop > Einstellungen > Erweiterungen > 'Erweiterung installieren' > diese .mcpb waehlen." -ForegroundColor Yellow
