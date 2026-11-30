<#
.SYNOPSIS
  Build portable Linux AppImage into release/linux/ and remove pack leftovers.
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$OutDir = Join-Path $Root "release\linux"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
# Clear prior failed/partial linux packs so the folder stays clean.
Get-ChildItem $OutDir -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

Push-Location $Root
try {
  npx --yes electron-builder --linux AppImage --publish never --config.directories.output=release/linux
  $code = $LASTEXITCODE
} finally {
  Pop-Location
}

# Always strip intermediates even if AppImage step failed.
Get-ChildItem $OutDir -Force -ErrorAction SilentlyContinue | Where-Object {
  $_.Name -match '^(linux-unpacked|__appImage|builder-debug|\.icon)' -or $_.Name -eq '.keep' -or $_.Name -eq 'STATUS.txt'
} | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

$appImage = Get-ChildItem $OutDir -Filter "FigmaConsoleMonitor-Portable-*.AppImage" -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if ($code -ne 0 -or -not $appImage) {
  throw "Linux AppImage pack failed or produced no portable artifact (exit $code). Use a Linux host or GitHub linux runner."
}

Write-Host "Linux portable: $($appImage.FullName)"
