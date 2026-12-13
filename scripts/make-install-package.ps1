# Builds release\py-ard-<version>-install.zip: the .vsix, the kit libraries, the Python examples and
# install\INSTALL.md - everything needed to set py-ard up on another Windows PC (see INSTALL.md).
# Usage (repo root): npm run package:install   (or: powershell -File scripts\make-install-package.ps1)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$version = (Get-Content packages\vscode-ext\package.json -Raw | ConvertFrom-Json).version
$vsix = "packages\vscode-ext\py-ard-vscode-$version.vsix"

npm run package
if ($LASTEXITCODE -ne 0) { throw "npm run package failed" }
if (-not (Test-Path $vsix)) { throw "$vsix was not built" }

$name = "py-ard-$version-install"
$stage = Join-Path $root "release\$name"
$zip = Join-Path $root "release\$name.zip"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
if (Test-Path $zip) { Remove-Item -Force $zip }
New-Item -ItemType Directory -Force $stage | Out-Null

Copy-Item install\INSTALL.md $stage
Copy-Item $vsix $stage
Copy-Item -Recurse libs (Join-Path $stage "libs")
Copy-Item -Recurse examples-py (Join-Path $stage "examples-py")

# .NET instead of Compress-Archive: PowerShell 5.1's cmdlet fails on files that are briefly locked (antivirus).
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item -Recurse -Force $stage
Write-Host "Created $zip ($([math]::Round((Get-Item $zip).Length / 1KB)) KB)"
