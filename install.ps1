# Deoid CLI installer for Windows (PowerShell).
# Usage: irm https://deoid.xyz/install.ps1 | iex
$ErrorActionPreference = "Stop"

$Base = if ($env:DEOID_CLI_BASE_URL) { $env:DEOID_CLI_BASE_URL } else { "https://deoid.xyz" }
$InstallDir = if ($env:DEOID_INSTALL_DIR) { $env:DEOID_INSTALL_DIR } else { Join-Path $env:USERPROFILE ".deoid" }
$BinDir = Join-Path $InstallDir "bin"

$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) {
  Write-Host "Deoid CLI needs Node.js 18 or newer."
  Write-Host "Install it from https://nodejs.org, then run this command again."
  exit 1
}
$NodeMajor = [int](& node -p "process.versions.node.split('.')[0]")
if ($NodeMajor -lt 18) {
  Write-Host "Deoid CLI needs Node.js 18 or newer. You have $(& node -v)."
  exit 1
}

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$CliPath = Join-Path $BinDir "deoid.mjs"
Invoke-WebRequest -Uri "$Base/deoid.mjs" -OutFile $CliPath -UseBasicParsing

$Launcher = Join-Path $BinDir "deoid.cmd"
$LauncherText = "@echo off`r`nnode `"%~dp0deoid.mjs`" %*`r`n"
Set-Content -Path $Launcher -Value $LauncherText -Encoding ASCII

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
$Parts = @()
if ($UserPath) { $Parts = $UserPath -split ";" | Where-Object { $_ -and $_.Trim() -ne "" } }
if ($Parts -notcontains $BinDir) {
  $NewPath = (@($Parts) + $BinDir) -join ";"
  [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  $env:Path = "$env:Path;$BinDir"
}

Write-Host ""
Write-Host "Deoid CLI installed at $Launcher"
if ([Environment]::UserInteractive) {
  Write-Host "Starting Deoid. It shows a code and opens your browser to approve this terminal."
  Write-Host ""
  & $Launcher
  exit $LASTEXITCODE
}
Write-Host "Run deoid in a new terminal to sign in and start."
Write-Host "If the deoid command is not found, restart your terminal."
