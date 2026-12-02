<#
.SYNOPSIS
  Download the latest (or given) GitHub Release Windows + Android builds, then
  relaunch the portable exe and sideload the APK. Used after Go! once CI finishes.
#>
[CmdletBinding()]
param(
  [string]$Root = "",
  [string]$Tag = "",
  [string]$Repo = "",
  [switch]$SkipWindows,
  [switch]$SkipAndroid,
  [switch]$NoRelaunch,
  [switch]$SkipDownload
)

$ErrorActionPreference = "Stop"
if (-not $Root) {
  if ($PSScriptRoot) {
    $Root = Split-Path -Parent $PSScriptRoot
  } else {
    $Root = (Get-Location).Path
  }
}

function Resolve-Repo {
  param([string]$Explicit)
  if ($Explicit) { return $Explicit }
  Push-Location $Root
  try {
    $url = git remote get-url origin 2>$null
  } finally {
    Pop-Location
  }
  if (-not $url) { throw "No git origin remote — pass -Repo owner/name" }
  if ($url -match 'github\.com[:/](?<owner>[^/]+)/(?<name>[^/.]+)') {
    return "$($Matches.owner)/$($Matches.name)"
  }
  throw "Could not parse GitHub repo from origin: $url"
}

$repoSlug = Resolve-Repo -Explicit $Repo
$winDir = Join-Path $Root "release\windows"
$androidDir = Join-Path $Root "release\android"
New-Item -ItemType Directory -Force -Path $winDir, $androidDir | Out-Null

Write-Host "Updating local clients from GitHub Releases ($repoSlug)"

if (-not $SkipDownload) {
  $gh = Get-Command gh -ErrorAction SilentlyContinue
  if (-not $gh) { throw "gh CLI not on PATH — needed to download the Release" }

  if (-not $Tag) {
    $Tag = gh release view -R $repoSlug --json tagName -q .tagName
    if (-not $Tag) { throw "No GitHub Releases found on $repoSlug" }
  }
  Write-Host "Using release $Tag"

  $stage = Join-Path $env:TEMP ("fcm-release-" + [guid]::NewGuid().ToString("n"))
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  try {
    # Windows portable + Android APKs from the Release.
    gh release download $Tag -R $repoSlug -D $stage -p "FigmaConsoleMonitor-Portable-*.exe" -p "FigmaConsoleMonitor-debug.apk" -p "FigmaConsoleMonitor-*.apk" --clobber
    if ($LASTEXITCODE -ne 0) { throw "gh release download failed ($LASTEXITCODE)" }

    $exe = Get-ChildItem $stage -Filter "FigmaConsoleMonitor-Portable-*.exe" -File -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($exe) {
      # Unlock the destination before replace (running portable exe locks itself).
      Get-Process -Name "Figma Console Monitor" -ErrorAction SilentlyContinue | Stop-Process -Force
      Start-Sleep -Milliseconds 800
      Get-ChildItem $winDir -Filter "FigmaConsoleMonitor-Portable-*.exe" -File -ErrorAction SilentlyContinue |
        Remove-Item -Force -ErrorAction SilentlyContinue
      Copy-Item $exe.FullName (Join-Path $winDir $exe.Name) -Force
      Write-Host "Windows → $(Join-Path $winDir $exe.Name)"
    } else {
      Write-Warning "No Windows portable .exe in release $Tag"
    }

    $apkNamed = Get-ChildItem $stage -Filter "FigmaConsoleMonitor-*.apk" -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -ne "FigmaConsoleMonitor-debug.apk" } |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    $apkDebug = Get-ChildItem $stage -Filter "FigmaConsoleMonitor-debug.apk" -File -ErrorAction SilentlyContinue |
      Select-Object -First 1
    # Prefer versioned APK (shared release version); keep debug name as install copy.
    $apkSrc = if ($apkNamed) { $apkNamed } else { $apkDebug }
    if ($apkSrc) {
      # Local android folder keeps only the current release — wipe older APKs first.
      Get-ChildItem $androidDir -Filter "*.apk" -File -ErrorAction SilentlyContinue |
        Remove-Item -Force -ErrorAction SilentlyContinue
      $destApk = Join-Path $androidDir "FigmaConsoleMonitor-debug.apk"
      Copy-Item $apkSrc.FullName $destApk -Force
      if ($apkNamed) {
        Copy-Item $apkNamed.FullName (Join-Path $androidDir $apkNamed.Name) -Force
      }
      Write-Host "Android → $destApk"
    } else {
      Write-Warning "No Android APK in release $Tag"
    }
  } finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$winExe = Get-ChildItem $winDir -Filter "FigmaConsoleMonitor-Portable-*.exe" -File -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -ExpandProperty FullName -First 1
$apk = Join-Path $androidDir "FigmaConsoleMonitor-debug.apk"

if (-not $SkipWindows) {
  if (-not $winExe -or -not (Test-Path $winExe)) {
    Write-Warning "Windows portable exe not found under release\windows\"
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
    Write-Warning "Android APK not found at $apk"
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
