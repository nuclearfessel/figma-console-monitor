<#
.SYNOPSIS
  Upgrade local Figma Console MCP and re-apply /monitor.
  Platform apps are built on GitHub Actions only — after you push, run
  scripts/update-local-clients.ps1 to pull Windows + Android from the Release.

.EXAMPLE
  .\scripts\update-mcp.ps1
  .\scripts\update-mcp.ps1 -Version 2.3.3
#>
[CmdletBinding()]
param(
  [string]$Version = "latest",
  [string]$McpRoot = $(if ($env:FIGMA_CONSOLE_MCP_ROOT) { $env:FIGMA_CONSOLE_MCP_ROOT } else { "D:\ClaudeLocalExperiments\figma-console-mcp-2.0.0" }),
  [string]$MonitorRoot = ""
)

if (-not $MonitorRoot) {
  if ($PSScriptRoot) {
    $MonitorRoot = Split-Path -Parent $PSScriptRoot
  } else {
    $MonitorRoot = (Get-Location).Path
  }
}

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

Write-Host "Installing figma_ds_inspection_snapshot MCP tool..."
node (Join-Path $MonitorRoot "scripts\apply-inspection-mcp-tool.mjs") --mcp $McpRoot --build

Write-Host "Syncing Simple DS System Status (Check! drift pack) into monitors..."
node (Join-Path $MonitorRoot "scripts\sync-simple-ds-status.mjs")

$pkgVersion = (Get-Content (Join-Path $McpRoot "package.json") -Raw | ConvertFrom-Json).version
$api = (Get-Content (Join-Path $MonitorRoot "shared\monitor-api-version.json") -Raw | ConvertFrom-Json).monitorApiVersion
Write-Host ""
Write-Host "Done. Local MCP is $pkgVersion with /monitor (monitorApiVersion=$api)."
Write-Host "1) Fully quit and reopen Cursor"
Write-Host "2) Open Desktop Bridge in Figma"
Write-Host "3) Push / Go! so GitHub Actions builds Win/Android/macOS/iOS"
Write-Host "4) Then: npm run update-local  (pulls Windows + Android from the GitHub Release)"
Write-Host "   adb install -r `"$MonitorRoot\release\android\FigmaConsoleMonitor-debug.apk`""
