<#
.SYNOPSIS
  Refresh the local Windows portable app and sideload the Android APK after a Go! build.
#>
[CmdletBinding()]
param(
  [string]$Root = (Split-Path -Parent $PSScriptRoot),
  [switch]$SkipWindows,
  [switch]$SkipAndroid,
  [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"
# Exactly one portable exe is kept under release/windows/ after pack:windows.
$winExe = Get-ChildItem (Join-Path $Root "release\windows\FigmaConsoleMonitor-Portable-*.exe") -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -ExpandProperty FullName -First 1
$apk = Join-Path $Root "release\android\FigmaConsoleMonitor-debug.apk"

Write-Host "Updating local clients from $Root"

if (-not $SkipWindows) {
  if (-not $winExe -or -not (Test-Path $winExe)) {
    Write-Warning "Windows portable exe not found under release\windows\ — run npm run pack:windows first"
  } else {
    Write-Host "Stopping running Figma Console Monitor (if any)…"
    Get-Process -Name "Figma Console Monitor" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 1
    if (-not $NoRelaunch) {
      Write-Host "Launching $winExe"
      Start-Process -FilePath $winExe
      Write-Host "Windows local app relaunched."
    } else {
      Write-Host "Windows build ready at $winExe (relaunch skipped)."
    }
  }
}

if (-not $SkipAndroid) {
  if (-not (Test-Path $apk)) {
    Write-Warning "Android APK not found at $apk — run npm run pack:android first"
  } else {
    $adb = Get-Command adb -ErrorAction SilentlyContinue
    if (-not $adb) {
      Write-Warning "adb not on PATH — install Android platform-tools or skip phone update"
    } else {
      Write-Host "Sideloading $apk …"
      & adb install -r $apk
      if ($LASTEXITCODE -eq 0) {
        Write-Host "Android local app updated on the connected device/emulator."
      } else {
        Write-Warning "adb install failed (device unplugged, unauthorized, or no device?). APK is at $apk"
      }
    }
  }
}
