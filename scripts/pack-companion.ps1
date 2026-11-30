<#
.SYNOPSIS
  Pack the A2UI Companion as one portable artifact per OS into release/companion/.
  Usage: .\scripts\pack-companion.ps1 [-Platform windows|linux|mac]
#>
param(
  [ValidateSet('windows', 'linux', 'mac')]
  [string]$Platform = 'windows'
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$OutDir = Join-Path $Root "release\companion"
$Config = Join-Path $Root "companion\electron-builder.json"
$Name = "A2UICompanion-Portable"

Write-Host "Stopping A2UI Companion if running…"
Get-Process -Name "A2UI Companion" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 600

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Push-Location $Root
try {
  switch ($Platform) {
    'windows' {
      npx --yes electron-builder --win portable --publish never --config $Config
    }
    'linux' {
      npx --yes electron-builder --linux AppImage --publish never --config $Config
    }
    'mac' {
      npx --yes electron-builder --mac zip --publish never --config $Config
    }
  }
  if ($LASTEXITCODE -ne 0) { throw "electron-builder failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
}

$pattern = switch ($Platform) {
  'windows' { "$Name-*.exe" }
  'linux' { "$Name-*.AppImage" }
  'mac' { "$Name-*.zip" }
}

$keep = Get-ChildItem $OutDir -Filter $pattern -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $keep) {
  throw "No $pattern found in $OutDir after pack"
}

Write-Host "Companion portable: $($keep.FullName)"
