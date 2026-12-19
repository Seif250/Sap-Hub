$ErrorActionPreference = "Stop"

$rootDir = Split-Path -Parent $PSScriptRoot
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$mingwBin = Join-Path $env:LOCALAPPDATA "mingw64\bin"
$toolchainBin = Join-Path $env:USERPROFILE ".rustup\toolchains\stable-x86_64-pc-windows-gnu\lib\rustlib\x86_64-pc-windows-gnu\bin"
$selfContained = Join-Path $toolchainBin "self-contained"

if (-not (Test-Path (Join-Path $cargoBin "cargo.exe"))) {
    throw "Rust cargo.exe not found in $cargoBin. Please install rustup (x86_64-pc-windows-gnu) first."
}

$extraPath = @($cargoBin)
if (Test-Path (Join-Path $mingwBin "as.exe")) {
    $extraPath += $mingwBin
}
$extraPath += @($selfContained, $toolchainBin)
$env:PATH = ($extraPath -join ";") + ";" + $env:PATH
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA "sap-hub-rust-target"

$manifest = Join-Path $rootDir "server\rust\Cargo.toml"
Write-Host "Building sap-hub-server.exe (release, zero-admin, target=$env:CARGO_TARGET_DIR)..." -ForegroundColor Cyan
& (Join-Path $cargoBin "cargo.exe") build --release --manifest-path $manifest
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$builtExe = Join-Path $env:CARGO_TARGET_DIR "release\sap-hub-server.exe"
$destExe = Join-Path $rootDir "sap-hub-server.exe"

# Stop running server cleanly before overwriting executable
try {
    Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/shutdown" -Method POST -TimeoutSec 2 | Out-Null
    Start-Sleep -Milliseconds 350
} catch {}

Copy-Item -Path $builtExe -Destination $destExe -Force
$sizeMb = [Math]::Round((Get-Item $destExe).Length / 1MB, 2)
Write-Host "Built successfully: $destExe ($sizeMb MB)" -ForegroundColor Green
