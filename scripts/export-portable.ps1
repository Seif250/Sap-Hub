$ErrorActionPreference = "Stop"

$src = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP "sap-hub-portable-stage"
$pkg = Join-Path $stage "SAP-Hub"

if (Test-Path $stage) {
    Remove-Item $stage -Recurse -Force
}
New-Item -ItemType Directory -Path $pkg -Force | Out-Null

# Root files
foreach ($f in @("sap-hub-app.exe", "sap-hub-server.exe", "index.html", "README.md")) {
    $p = Join-Path $src $f
    if (Test-Path $p -PathType Leaf) {
        Copy-Item -Path $p -Destination $pkg -Force
    }
}

# Clean source, extension & tests folders
foreach ($d in @("src", "extension", "tests")) {
    $dp = Join-Path $src $d
    if (Test-Path $dp -PathType Container) {
        Copy-Item -Path $dp -Destination (Join-Path $pkg $d) -Recurse -Force
    }
}

# Runtime scripts only (no build scripts needed on target PC)
$pkgScripts = Join-Path $pkg "scripts"
New-Item -ItemType Directory -Path $pkgScripts -Force | Out-Null
foreach ($s in @("start-sap-hub.bat", "stop-sap-hub.bat", "enable-startup.bat", "disable-startup.bat", "install-extension.bat")) {
    $sp = Join-Path $src "scripts\$s"
    if (Test-Path $sp -PathType Leaf) {
        Copy-Item -Path $sp -Destination $pkgScripts -Force
    }
}

# Server runtime dependencies (explicitly excludes server\rust and server\runtime!)
$pkgServer = Join-Path $pkg "server"
New-Item -ItemType Directory -Path $pkgServer -Force | Out-Null
$psServer = Join-Path $src "server\server.ps1"
if (Test-Path $psServer -PathType Leaf) {
    Copy-Item -Path $psServer -Destination $pkgServer -Force
}
$wvSrc = Join-Path $src "server\webview2"
if (Test-Path $wvSrc -PathType Container) {
    Copy-Item -Path $wvSrc -Destination (Join-Path $pkgServer "webview2") -Recurse -Force
}

$readmeLines = @(
    "SAP Student Hub - Portable Edition (Zero Admin)",
    "",
    "Method 1 - Easiest (ZERO browser extension needed):",
    "  1. Double-click sap-hub-app.exe.",
    "  2. Click the 'SAP Sign-In' tab inside the app and sign in once.",
    "  3. Cookies auto-sync and it switches back to Sales Assistant automatically!",
    "",
    "Method 2 - Browser + Extension:",
    "  1. Run scripts\install-extension.bat (copies path & opens edge://extensions),",
    "     enable Developer Mode, click Load unpacked, press Ctrl+V and Enter.",
    "  2. Double-click sap-hub-server.exe (starts silently & opens http://localhost:8787).",
    "",
    "Optional helpers (inside scripts\):",
    "  - scripts\enable-startup.bat  : Auto-start server silently on Windows login.",
    "  - scripts\disable-startup.bat : Remove from Windows Startup Apps.",
    "  - scripts\stop-sap-hub.bat    : Stop the running background server."
)
[System.IO.File]::WriteAllText((Join-Path $pkg "HOW-TO-RUN.txt"), ($readmeLines -join "`r`n"), [System.Text.Encoding]::UTF8)

$distDir = Join-Path $src "dist"
if (-not (Test-Path $distDir)) {
    New-Item -ItemType Directory -Path $distDir -Force | Out-Null
}
$outZip = Join-Path $distDir "SAP-Hub-Portable.zip"
if (Test-Path $outZip) {
    Remove-Item $outZip -Force
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $outZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

Remove-Item $stage -Recurse -Force
$sizeMb = [Math]::Round((Get-Item $outZip).Length / 1MB, 2)
Write-Host "Created: $outZip ($sizeMb MB)" -ForegroundColor Green
