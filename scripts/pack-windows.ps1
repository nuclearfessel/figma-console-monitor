<#
.SYNOPSIS
  Build one portable Windows .exe into release/windows/ and remove extras.
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$OutDir = Join-Path $Root "release\windows"
$Name = "FigmaConsoleMonitor-Portable"

Write-Host "Stopping Figma Console Monitor if running (unlocks pack output)…"
Get-Process -Name "Figma Console Monitor" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 800

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Push-Location $Root
try {
  npx --yes electron-builder --win portable --publish never --config.directories.output=release/windows
  if ($LASTEXITCODE -ne 0) { throw "electron-builder failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
}

# Keep exactly one portable .exe — drop duplicates, 7z leftovers, unpacked dir, debug yml.
$keep = Get-ChildItem $OutDir -Filter "$Name-*.exe" -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $keep) {
  throw "No $Name-*.exe found in $OutDir after pack"
}

Get-ChildItem $OutDir -Force | ForEach-Object {
  if ($_.FullName -eq $keep.FullName) { return }
  Write-Host "Removing extra: $($_.Name)"
  Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "Windows portable: $($keep.FullName)"
