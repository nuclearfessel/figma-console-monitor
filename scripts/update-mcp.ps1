<#
.SYNOPSIS
  Upgrade local Figma Console MCP, re-apply /monitor, rebuild Windows + Android clients.

.EXAMPLE
  .\scripts\update-mcp.ps1
  .\scripts\update-mcp.ps1 -Version 2.3.3
#>
[CmdletBinding()]
param(
  [string]$Version = "latest",
  [string]$McpRoot = $(if ($env:FIGMA_CONSOLE_MCP_ROOT) { $env:FIGMA_CONSOLE_MCP_ROOT } else { "D:\ClaudeLocalExperiments\figma-console-mcp-2.0.0" }),
  [string]$MonitorRoot = $PSScriptRoot | Split-Path -Parent,
  [string]$AndroidRoot = (Join-Path ($PSScriptRoot | Split-Path -Parent) "android"),
  [switch]$SkipWindowsPack,
  [switch]$SkipAndroid
)

$ErrorActionPreference = "Stop"

function Resolve-ReleaseTag([string]$ver) {
  if ($ver -and $ver -ne "latest") {
    if ($ver -notmatch '^v') { return "v$ver" }
    return $ver
  }
  $tag = gh release view -R southleft/figma-console-mcp --json tagName -q .tagName
  if (-not $tag) { throw "Could not resolve latest release tag" }
  return $tag
}

if (-not (Test-Path $McpRoot)) {
  New-Item -ItemType Directory -Path $McpRoot | Out-Null
}

$tag = Resolve-ReleaseTag $Version
Write-Host "Updating Figma Console MCP to $tag"
Write-Host "Target: $McpRoot"

$tmp = Join-Path $env:TEMP ("figma-console-mcp-update-" + [guid]::NewGuid().ToString("n"))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Push-Location $tmp
  gh release download $tag -R southleft/figma-console-mcp --archive zip -O release.zip
  Expand-Archive .\release.zip -DestinationPath .\unpacked -Force
  $src = Get-ChildItem .\unpacked -Directory | Select-Object -First 1
  if (-not $src) { throw "Release archive had no top-level folder" }

  Get-ChildItem $McpRoot -Force | ForEach-Object {
    Remove-Item $_.FullName -Recurse -Force
  }
  Copy-Item (Join-Path $src.FullName "*") $McpRoot -Recurse -Force
  Pop-Location
} finally {
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

Write-Host "Installing MCP dependencies..."
Push-Location $McpRoot
npm install
Pop-Location

Write-Host "Re-applying desktop /monitor API patch (includes monitorApiVersion)..."
node (Join-Path $MonitorRoot "scripts\apply-monitor-api.mjs") --mcp $McpRoot --build

Write-Host "Syncing Simple DS System Status (Check! drift pack) into monitors..."
node (Join-Path $MonitorRoot "scripts\sync-simple-ds-status.mjs")

if (-not $SkipWindowsPack) {
  Write-Host "Rebuilding Windows portable EXE..."
  Push-Location $MonitorRoot
  npm run pack:portable
  Pop-Location
}

if (-not $SkipAndroid) {
  if (-not (Test-Path (Join-Path $AndroidRoot "gradlew.bat"))) {
    Write-Warning "Android project missing gradlew.bat at $AndroidRoot — skipped"
  } else {
    Write-Host "Building Android debug APK..."
    Push-Location $AndroidRoot
    .\gradlew.bat assembleDebug
    Pop-Location
    $apk = Get-ChildItem (Join-Path $AndroidRoot "app\build\outputs\apk\debug\*.apk") | Select-Object -First 1
    if ($apk) {
      $outDir = Join-Path $MonitorRoot "release\android"
      New-Item -ItemType Directory -Force -Path $outDir | Out-Null
      $dest = Join-Path $outDir "FigmaConsoleMonitor-debug.apk"
      Copy-Item $apk.FullName $dest -Force
      New-Item -ItemType Directory -Force -Path (Join-Path $AndroidRoot "release") | Out-Null
      Copy-Item $apk.FullName (Join-Path $AndroidRoot "release\FigmaConsoleMonitor-debug.apk") -Force
      Write-Host "Android APK: $dest"
    }
  }
}

$pkgVersion = (Get-Content (Join-Path $McpRoot "package.json") -Raw | ConvertFrom-Json).version
$api = (Get-Content (Join-Path $MonitorRoot "shared\monitor-api-version.json") -Raw | ConvertFrom-Json).monitorApiVersion
Write-Host ""
Write-Host "Done. Local MCP is $pkgVersion with /monitor (monitorApiVersion=$api)."
Write-Host "1) Fully quit and reopen Cursor"
Write-Host "2) Open Desktop Bridge in Figma"
Write-Host "3) Relaunch Windows monitor: $MonitorRoot\release\FigmaConsoleMonitor-Portable-*.exe"
Write-Host "4) Sideload Android APK: $MonitorRoot\release\android\FigmaConsoleMonitor-debug.apk"
Write-Host "   adb install -r `"$MonitorRoot\release\android\FigmaConsoleMonitor-debug.apk`""
