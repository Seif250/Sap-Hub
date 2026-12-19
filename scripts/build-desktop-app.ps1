$ErrorActionPreference = "Stop"

$rootDir = Split-Path -Parent $PSScriptRoot
$wvDir = Join-Path $rootDir "server\webview2"
$csPath = Join-Path $rootDir "server\desktop\SapHubApp.cs"
$outExe = Join-Path $rootDir "sap-hub-app.exe"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $csc)) {
    throw ".NET Framework C# compiler not found at $csc"
}

if (-not (Test-Path $wvDir)) {
    New-Item -ItemType Directory -Path $wvDir -Force | Out-Null
}

$coreDll = Join-Path $wvDir "Microsoft.Web.WebView2.Core.dll"
$winformsDll = Join-Path $wvDir "Microsoft.Web.WebView2.WinForms.dll"
$loaderDll = Join-Path $wvDir "WebView2Loader.dll"

if (-not ((Test-Path $coreDll) -and (Test-Path $winformsDll) -and (Test-Path $loaderDll))) {
    Write-Host "Downloading official Microsoft.Web.WebView2 NuGet package..." -ForegroundColor Cyan
    $zipPath = Join-Path $env:TEMP "webview2-nuget.zip"
    $extractDir = Join-Path $env:TEMP "webview2-nuget-pkg"
    if (Test-Path $extractDir) { Remove-Item $extractDir -Recurse -Force }
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2" -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force

    $foundCore = Get-ChildItem (Join-Path $extractDir "lib") -Recurse -Filter "Microsoft.Web.WebView2.Core.dll" | Where-Object { $_.Directory.Name -match '^net4' } | Sort-Object { $_.Directory.Name } -Descending | Select-Object -First 1
    $foundWinForms = Get-ChildItem (Join-Path $extractDir "lib") -Recurse -Filter "Microsoft.Web.WebView2.WinForms.dll" | Where-Object { $_.Directory.Name -match '^net4' } | Sort-Object { $_.Directory.Name } -Descending | Select-Object -First 1
    $foundLoader = Join-Path $extractDir "runtimes\win-x64\native\WebView2Loader.dll"

    if (-not $foundCore -or -not $foundWinForms -or -not (Test-Path $foundLoader)) {
        throw "Could not locate required WebView2 DLLs inside NuGet package."
    }

    Copy-Item $foundCore.FullName $coreDll -Force
    Copy-Item $foundWinForms.FullName $winformsDll -Force
    Copy-Item $foundLoader $loaderDll -Force

    Remove-Item $zipPath, $extractDir -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Saved WebView2 DLLs to $wvDir" -ForegroundColor Green
}

# Stop running sap-hub-app before overwriting executable
Get-Process -Name "sap-hub-app" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 200

Write-Host "Compiling sap-hub-app.exe (native Windows x64, zero-admin)..." -ForegroundColor Cyan
& $csc /nologo /optimize+ /platform:x64 /target:winexe `
    "/out:$outExe" `
    /r:System.dll `
    /r:System.Core.dll `
    /r:System.Drawing.dll `
    /r:System.Windows.Forms.dll `
    /r:System.Net.Http.dll `
    /r:System.Web.Extensions.dll `
    "/r:$coreDll" `
    "/r:$winformsDll" `
    $csPath

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$sizeKb = [Math]::Round((Get-Item $outExe).Length / 1KB, 1)
Write-Host "Built successfully: $outExe ($sizeKb KB)" -ForegroundColor Green
