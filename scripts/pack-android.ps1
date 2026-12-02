<#
.SYNOPSIS
  Build the Android debug APK into release/android/
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$AndroidRoot = Join-Path $Root "android"
$OutDir = Join-Path $Root "release\android"

if (-not (Test-Path (Join-Path $AndroidRoot "gradlew.bat"))) {
  throw "Android project missing at $AndroidRoot"
}

Write-Host "Building Android debug APK..."
Push-Location $AndroidRoot
try {
  .\gradlew.bat assembleDebug
} finally {
  Pop-Location
}

$apk = Get-ChildItem (Join-Path $AndroidRoot "app\build\outputs\apk\debug\*.apk") |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $apk) {
  throw "No debug APK found under app\build\outputs\apk\debug"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
# Keep only the current local APK — drop prior release copies.
Get-ChildItem $OutDir -Filter "*.apk" -File -ErrorAction SilentlyContinue |
  Remove-Item -Force -ErrorAction SilentlyContinue
$dest = Join-Path $OutDir "FigmaConsoleMonitor-debug.apk"
Copy-Item $apk.FullName $dest -Force
Write-Host "Android APK: $dest"
