param(
    [int]$Port = 8787,
    [switch]$NoBrowser
)

$ErrorActionPreference = "Continue"

# Automatically stop any previous server.ps1 PowerShell process holding the port (excluding self and parent)
try {
    $currentPid = $PID
    $selfProc = Get-CimInstance Win32_Process -Filter "ProcessId = $currentPid" -ErrorAction SilentlyContinue
    $parentPid = if ($selfProc) { $selfProc.ParentProcessId } else { 0 }
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" -ErrorAction SilentlyContinue |
        Where-Object {
            $_.ProcessId -ne $currentPid -and
            $_.ProcessId -ne $parentPid -and
            $_.CommandLine -match "server\.ps1"
        } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 500
} catch {}

try {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12 -bor 12288
} catch {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
}
[System.Net.ServicePointManager]::DefaultConnectionLimit = 256
[System.Net.ServicePointManager]::MaxServicePointIdleTime = 35000
[System.Net.ServicePointManager]::Expect100Continue = $false
[System.Net.ServicePointManager]::UseNagleAlgorithm = $false

$listener = New-Object System.Net.HttpListener
$lanEnabled = $false
$tcpForwarder = $null
try {
    $listener.Prefixes.Add("http://+:$Port/")
    $listener.Start()
    $lanEnabled = $true
} catch {
    try { $listener.Close() } catch {}
    $internalPort = $Port + 100
    $listener = New-Object System.Net.HttpListener
    $prefix = "http://127.0.0.1:$internalPort/"
    $listener.Prefixes.Add($prefix)
    try {
        $listener.Start()
        # Zero-Admin LAN bridge: Dual-stack TcpListener on port $Port forwards to 127.0.0.1:$internalPort
        try {
            $tcpForwarder = [System.Net.Sockets.TcpListener]::Create($Port)
            $tcpForwarder.Start()
        } catch {
            $tcpForwarder = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
            $tcpForwarder.Start()
        }
        $lanEnabled = $true

        $acceptPool = [runspacefactory]::CreateRunspacePool(1, 2)
        $acceptPool.Open()
        $workerPool = [runspacefactory]::CreateRunspacePool(4, 96)
        $workerPool.Open()
        $acceptPs = [powershell]::Create()
        $acceptPs.RunspacePool = $acceptPool
        [void]$acceptPs.AddScript({
            param($tcpListener, $targetPort, $wPool)
            $workerJobs = New-Object System.Collections.Generic.List[object]
            while ($true) {
                try {
                    $client = $tcpListener.AcceptTcpClient()
                    for ($wi = $workerJobs.Count - 1; $wi -ge 0; $wi--) {
                        if ($workerJobs[$wi].Handle.IsCompleted) {
                            try { $workerJobs[$wi].Ps.EndInvoke($workerJobs[$wi].Handle) } catch {}
                            try { $workerJobs[$wi].Ps.Dispose() } catch {}
                            $workerJobs.RemoveAt($wi)
                        }
                    }
                    $worker = [powershell]::Create()
                    $worker.RunspacePool = $wPool
                    [void]$worker.AddScript({
                        param($c, $tPort)
                        $up = $null
                        try {
                            $c.NoDelay = $true
                            $c.ReceiveTimeout = 70000
                            $c.SendTimeout = 70000
                            $cs = $c.GetStream()
                            $up = New-Object System.Net.Sockets.TcpClient("127.0.0.1", $tPort)
                            $up.NoDelay = $true
                            $up.ReceiveTimeout = 70000
                            $up.SendTimeout = 70000
                            $us = $up.GetStream()

                            # Read initial HTTP request headers, rewrite Host & enforce upstream Connection: close so sockets never stall workers
                            $buf = New-Object byte[] 16384
                            $acc = New-Object System.Collections.Generic.List[byte]
                            $headerEnd = -1
                            while ($headerEnd -lt 0 -and $acc.Count -lt 65536) {
                                $n = $cs.Read($buf, 0, $buf.Length)
                                if ($n -le 0) { break }
                                for ($i = 0; $i -lt $n; $i++) { $acc.Add($buf[$i]) }
                                $txt = [System.Text.Encoding]::ASCII.GetString($acc.ToArray())
                                $idx = $txt.IndexOf("`r`n`r`n")
                                if ($idx -ge 0) { $headerEnd = $idx + 4 }
                            }
                            if ($acc.Count -gt 0) {
                                $rawArr = $acc.ToArray()
                                if ($headerEnd -gt 0) {
                                    $hdrStr = [System.Text.Encoding]::ASCII.GetString($rawArr, 0, $headerEnd)
                                    $hdrStr = [regex]::Replace($hdrStr, "(?im)^Host:\s*[^\r\n]+", "Host: 127.0.0.1:$tPort")
                                    if ($hdrStr -match "(?im)^Connection:\s*[^\r\n]+") {
                                        $hdrStr = [regex]::Replace($hdrStr, "(?im)^Connection:\s*[^\r\n]+", "Connection: close")
                                    } else {
                                        $hdrStr = [regex]::Replace($hdrStr, "\r\n\r\n$", "`r`nConnection: close`r`n`r`n")
                                    }
                                    $hdrBytes = [System.Text.Encoding]::ASCII.GetBytes($hdrStr)
                                    $us.Write($hdrBytes, 0, $hdrBytes.Length)
                                    if ($rawArr.Length -gt $headerEnd) {
                                        $us.Write($rawArr, $headerEnd, $rawArr.Length - $headerEnd)
                                    }
                                } else {
                                    $us.Write($rawArr, 0, $rawArr.Length)
                                }
                                $us.Flush()
                            }

                            $t1 = $cs.CopyToAsync($us)
                            $t2 = $us.CopyToAsync($cs)
                            [void]$t2.GetAwaiter().GetResult()
                            try { $cs.Flush() } catch {}
                        } catch {
                        } finally {
                            try { if ($up) { $up.Close() } } catch {}
                            try { if ($c) { $c.Close() } } catch {}
                        }
                    }).AddArgument($client).AddArgument($targetPort)
                    $wh = $worker.BeginInvoke()
                    $workerJobs.Add([pscustomobject]@{ Ps = $worker; Handle = $wh })
                } catch {
                    break
                }
            }
        }).AddArgument($tcpForwarder).AddArgument($internalPort).AddArgument($workerPool)
        [void]$acceptPs.BeginInvoke()
    } catch {
        Write-Host "Failed to start listener on port $Port : $_" -ForegroundColor Red
        exit 1
    }
}

$lanIps = @()
try {
    $lanIps = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress)
} catch {}

Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  SAP Student Hub Local Server Running!" -ForegroundColor Green
Write-Host "  Local URL: http://localhost:$Port" -ForegroundColor Yellow
if ($lanEnabled -and $lanIps.Count -gt 0) {
    foreach ($ip in $lanIps) {
        Write-Host "  LAN URL (Other Laptop): http://${ip}:$Port" -ForegroundColor Green
    }
} elseif (-not $lanEnabled) {
    Write-Host "  LAN mode off (Run enable-lan-access.bat as Admin once to enable)" -ForegroundColor DarkYellow
}
Write-Host "  Keep this window open while using the tool." -ForegroundColor Gray
Write-Host "=========================================================" -ForegroundColor Cyan

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Open browser automatically unless -NoBrowser is passed
if (-not $NoBrowser) {
    Start-Process "http://localhost:$Port"
}

# Shared thread-safe state & RAM static file cache (auto-invalidated by LastWriteTimeUtc.Ticks)
$sharedState = [hashtable]::Synchronized(@{
    lastSyncedCookie = ""
    lastSyncedTime   = ""
    latestFpl9Item   = $null
    staticCache      = [System.Collections.Concurrent.ConcurrentDictionary[string, object]]::new()
})

$httpPool = [runspacefactory]::CreateRunspacePool(4, 48)
$httpPool.Open()

$handleHttpRequest = {
    param($context, $scriptDir, $sharedState)
    try {
        $req = $context.Request
        $res = $context.Response

        # Add CORS headers
        $res.Headers.Add("Access-Control-Allow-Origin", "*")
        $res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        $res.Headers.Add("Access-Control-Allow-Headers", "Content-Type, X-Sap-Cookie, Authorization")

        if ($req.HttpMethod -eq "OPTIONS") {
            $res.StatusCode = 200
            $res.Close()
            return
        }

        $path = $req.Url.LocalPath

        if ($path -eq "/" -or $path -eq "/index.html") {
            $htmlPath = Join-Path $scriptDir "index.html"
            if (Test-Path $htmlPath -PathType Leaf) {
                $fi = [System.IO.FileInfo]::new($htmlPath)
                $cKey = "$htmlPath|$($fi.LastWriteTimeUtc.Ticks)"
                $bytes = $null
                if (-not $sharedState.staticCache.TryGetValue($cKey, [ref]$bytes)) {
                    $bytes = [System.IO.File]::ReadAllBytes($htmlPath)
                    [void]$sharedState.staticCache.TryAdd($cKey, $bytes)
                }
                $res.ContentType = "text/html; charset=utf-8"
                $res.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate")
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            } else {
                $res.StatusCode = 404
            }
            $res.Close()
            return
        }

        # Serve modular static assets (.js, .css, .json, .svg, .png) from sap-hub directory with RAM cache
        $cleanRelPath = $path.TrimStart('/').Replace('/', '\')
        if ($cleanRelPath -and -not $cleanRelPath.StartsWith("api\") -and $cleanRelPath -notmatch "\.\.") {
            $staticFilePath = Join-Path $scriptDir $cleanRelPath
            if (Test-Path $staticFilePath -PathType Leaf) {
                $fi = [System.IO.FileInfo]::new($staticFilePath)
                $ext = $fi.Extension.ToLowerInvariant()
                $contentType = switch ($ext) {
                    ".js"   { "application/javascript; charset=utf-8" }
                    ".css"  { "text/css; charset=utf-8" }
                    ".json" { "application/json; charset=utf-8" }
                    ".svg"  { "image/svg+xml" }
                    ".png"  { "image/png" }
                    ".jpg"  { "image/jpeg" }
                    ".ico"  { "image/x-icon" }
                    default { "application/octet-stream" }
                }
                $cKey = "$staticFilePath|$($fi.LastWriteTimeUtc.Ticks)"
                $bytes = $null
                if (-not $sharedState.staticCache.TryGetValue($cKey, [ref]$bytes)) {
                    $bytes = [System.IO.File]::ReadAllBytes($staticFilePath)
                    [void]$sharedState.staticCache.TryAdd($cKey, $bytes)
                }
                $res.ContentType = $contentType
                $res.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate")
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.Close()
                return
            }
        }

        if ($path -eq "/api/ping") {
            $json = '{"ok":true,"status":"running"}'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        # -------------------------------------------------------------
        # Auto-Sync Cookie Endpoints (Extension Sync)
        # -------------------------------------------------------------
        if ($path -eq "/api/sync-cookies" -and $req.HttpMethod -eq "POST") {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $rawBody = $reader.ReadToEnd()
            $reader.Close()

            $payload = $rawBody | ConvertFrom-Json
            $syncedCookie = [string]$payload.cookie
            $hasSession = [bool]$payload.hasSessionId

            if ($syncedCookie) {
                $cookieFile = Join-Path $scriptDir "active_cookie.txt"
                [System.IO.File]::WriteAllText($cookieFile, $syncedCookie, [System.Text.Encoding]::UTF8)
                $sharedState.lastSyncedCookie = $syncedCookie
                $sharedState.lastSyncedTime = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ss")
                Write-Host "[Auto-Sync] Received fresh SAP cookies from Extension! (HasSession: $hasSession)" -ForegroundColor Green
            }

            $json = '{"ok":true,"message":"Cookies synced successfully"}'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        if ($path -eq "/api/get-cookies") {
            $cookieContent = ""
            if ($sharedState.lastSyncedCookie) {
                $cookieContent = [string]$sharedState.lastSyncedCookie
            } else {
                $cookieFile = Join-Path $scriptDir "active_cookie.txt"
                if (Test-Path $cookieFile) {
                    $cookieContent = [System.IO.File]::ReadAllText($cookieFile, [System.Text.Encoding]::UTF8)
                    $sharedState.lastSyncedCookie = $cookieContent
                }
            }

            $hasSession = if ($cookieContent) { $cookieContent.Contains("SAP_SESSIONID") } else { $false }
            $retObj = @{
                ok = $true
                hasCookie = [bool]$cookieContent
                hasSessionId = $hasSession
                cookie = $cookieContent
                updatedAt = $sharedState.lastSyncedTime
            }
            $json = $retObj | ConvertTo-Json -Compress
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        # -------------------------------------------------------------
        # Live Traffic Recorder (Intercepts SAP clicks, requests & notes)
        # -------------------------------------------------------------
        if ($path -eq "/api/log-traffic" -and $req.HttpMethod -eq "POST") {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $rawBody = $reader.ReadToEnd()
            $reader.Close()

            $trafficDir = Join-Path $scriptDir "traffic_logs"
            if (-not (Test-Path $trafficDir)) { New-Item -ItemType Directory -Path $trafficDir -Force | Out-Null }
            $trafficFile = Join-Path $trafficDir "traffic.jsonl"

            try {
                if (Test-Path $trafficFile) {
                    $fInfo = Get-Item $trafficFile -ErrorAction SilentlyContinue
                    if ($fInfo -and $fInfo.Length -gt 5242880) {
                        Set-Content -Path $trafficFile -Value "" -Encoding UTF8
                    }
                }

                $item = $rawBody | ConvertFrom-Json
                $actionName = if ($item.action) { $item.action } else { "SAP Event" }
                $statusStr = if ($item.status) { "Status $($item.status)" } else { "Outgoing" }
                Write-Host "[SAP Traffic] $actionName - $statusStr ($($rawBody.Length) bytes)" -ForegroundColor Yellow

                if (($item.url -and $item.url.Contains("webgui")) -or ($item.action -and $item.action.Contains("Account balance"))) {
                    $sharedState.latestFpl9Item = @{
                        timestamp = $item.timestamp
                        action = $item.action
                        url = $item.url
                        responseSnippet = $item.responseSnippet
                    }
                }

                $compactSnippet = if ($item.responseSnippet -and $item.responseSnippet.Length -gt 12000) {
                    if ($item.url -and $item.url.Contains("webgui")) { $item.responseSnippet } else { $item.responseSnippet.Substring(0, 12000) }
                } else {
                    $item.responseSnippet
                }
                $compactObj = @{
                    timestamp = $item.timestamp
                    action = $item.action
                    userClick = $item.userClick
                    userInput = $item.userInput
                    method = $item.method
                    status = $item.status
                    url = $item.url
                    requestBody = $item.requestBody
                    responseSnippet = $compactSnippet
                }
                $compactLine = $compactObj | ConvertTo-Json -Compress -Depth 4
                [System.IO.File]::AppendAllText($trafficFile, $compactLine + "`n", [System.Text.Encoding]::UTF8)

                if ($item.cookie -and $item.cookie.Contains("SAP_SESSIONID")) {
                    $cookieFile = Join-Path $scriptDir "active_cookie.txt"
                    [System.IO.File]::WriteAllText($cookieFile, $item.cookie, [System.Text.Encoding]::UTF8)
                    $sharedState.lastSyncedCookie = $item.cookie
                    $sharedState.lastSyncedTime = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ss")
                }
            } catch {}

            $json = '{"ok":true,"logged":true}'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        if ($path -eq "/api/recorder/recent") {
            $recent = @()
            if ($sharedState.latestFpl9Item) {
                $recent += $sharedState.latestFpl9Item
            }
            $json = @{ ok = $true; total = $recent.Count; items = $recent } | ConvertTo-Json -Depth 4 -Compress
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        if ($path -eq "/api/recorder/clear" -and $req.HttpMethod -eq "POST") {
            $trafficDir = Join-Path $scriptDir "traffic_logs"
            $trafficFile = Join-Path $trafficDir "traffic.jsonl"
            if (Test-Path $trafficFile) {
                Set-Content -Path $trafficFile -Value "" -Encoding UTF8
            }
            $json = '{"ok":true,"message":"Traffic log cleared"}'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            return
        }

        if ($path -eq "/api/sap" -and $req.HttpMethod -eq "POST") {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $rawBody = $reader.ReadToEnd()
            $reader.Close()

            $payload = $rawBody | ConvertFrom-Json
            $targetUrl = [string]$payload.url
            $method = if ($payload.method) { [string]$payload.method } else { "GET" }
            $cookie = [string]$payload.cookie
            $postBody = [string]$payload.body
            $referer = if ($payload.referer) { [string]$payload.referer } else { "https://prd-sap.sms.britishcouncil.org/sap/bc/webdynpro/sap/z_her_wa_student?WDCONFIGURATIONID=Z_HER_AC_STUDENT" }

            if (-not $cookie) {
                if ($sharedState.lastSyncedCookie) {
                    $cookie = [string]$sharedState.lastSyncedCookie
                } else {
                    $cookieFile = Join-Path $scriptDir "active_cookie.txt"
                    if (Test-Path $cookieFile) {
                        $cookie = [System.IO.File]::ReadAllText($cookieFile, [System.Text.Encoding]::UTF8)
                        $sharedState.lastSyncedCookie = $cookie
                    }
                }
            }

            $reqTimeoutMs = if ($payload.timeoutMs) {
                [math]::Max(5000, [math]::Min(65000, [int]$payload.timeoutMs))
            } elseif ($method -eq "GET") {
                25000
            } else {
                35000
            }

            Write-Host "[SAP Proxy] $method $targetUrl" -ForegroundColor Cyan

            $resultObj = $null
            for ($attempt = 0; $attempt -lt 2; $attempt++) {
                try {
                    try {
                        $sp = [System.Net.ServicePointManager]::FindServicePoint([uri]$targetUrl)
                        if ($sp) { $sp.ConnectionLeaseTimeout = 45000 }
                    } catch {}

                    $webReq = [System.Net.HttpWebRequest]::Create($targetUrl)
                    $webReq.Method = $method
                    $webReq.KeepAlive = $true
                    $webReq.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
                    $webReq.AllowAutoRedirect = $true
                    $webReq.Timeout = $reqTimeoutMs
                    $webReq.ReadWriteTimeout = $reqTimeoutMs
                    $webReq.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
                    $webReq.Accept = "*/*"
                    $webReq.Referer = $referer
                    $webReq.Headers.Add("Accept-Language", "en-GB,en;q=0.9,en-US;q=0.8")
                    $webReq.Headers.Add("Cache-Control", "no-cache")
                    $webReq.Headers.Add("Pragma", "no-cache")
                    $webReq.Headers.Add("X-Requested-With", "XMLHttpRequest")
                    $webReq.Headers.Add("X-XHR-Logon", "accept")

                    if ($cookie) {
                        $webReq.Headers.Add("Cookie", $cookie)
                    }

                    if ($method -eq "POST") {
                        $webReq.ContentType = "application/x-www-form-urlencoded; charset=utf-8"
                        $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($postBody)
                        $webReq.ContentLength = $bodyBytes.Length
                        $reqStream = $webReq.GetRequestStream()
                        $reqStream.Write($bodyBytes, 0, $bodyBytes.Length)
                        $reqStream.Close()
                    }

                    $webRes = [System.Net.HttpWebResponse]$webReq.GetResponse()
                    $resStream = $webRes.GetResponseStream()
                    $resReader = New-Object System.IO.StreamReader($resStream, [System.Text.Encoding]::UTF8)
                    $resText = $resReader.ReadToEnd()
                    $resReader.Close()

                    $setCookieHeader = $webRes.Headers["Set-Cookie"]
                    $sessionState = $webRes.Headers["sap-session-state"]
                    $finalUrl = $webRes.ResponseUri.ToString()
                    $statusCode = [int]$webRes.StatusCode
                    $webRes.Close()

                    $resultObj = @{
                        ok = $true
                        status = $statusCode
                        finalUrl = $finalUrl
                        setCookie = $setCookieHeader
                        sessionState = $sessionState
                        body = $resText
                    }
                    break
                } catch [System.Net.WebException] {
                    $ex = $_.Exception
                    $transientStatuses = @(
                        [System.Net.WebExceptionStatus]::KeepAliveFailure,
                        [System.Net.WebExceptionStatus]::ConnectionClosed,
                        [System.Net.WebExceptionStatus]::ReceiveFailure,
                        [System.Net.WebExceptionStatus]::SendFailure,
                        [System.Net.WebExceptionStatus]::Timeout,
                        [System.Net.WebExceptionStatus]::PipelineFailure
                    )
                    if ($attempt -eq 0 -and $method -eq "GET" -and ($transientStatuses -contains $ex.Status)) {
                        Start-Sleep -Milliseconds 150
                        continue
                    }

                    $errBody = ""
                    $errStatus = 500
                    if ($ex.Response) {
                        $httpErr = [System.Net.HttpWebResponse]$ex.Response
                        $errStatus = [int]$httpErr.StatusCode
                        $errStream = $httpErr.GetResponseStream()
                        if ($errStream) {
                            $errReader = New-Object System.IO.StreamReader($errStream, [System.Text.Encoding]::UTF8)
                            $errBody = $errReader.ReadToEnd()
                            $errReader.Close()
                        }
                    }
                    $isExpired = $errStatus -eq 403 -or $errStatus -eq 401 -or ($httpErr -and $httpErr.Headers["X-XHR-Logon"])
                    $errMsg = if ($isExpired) {
                        "SAP session expired (HTTP $errStatus). Please paste a fresh cookie/fetch from your SAP tab."
                    } else {
                        $ex.Message
                    }
                    Write-Host "[SAP Proxy Error] $errStatus : $errMsg" -ForegroundColor Red
                    $resultObj = @{
                        ok = $false
                        status = $errStatus
                        error = $errMsg
                        sessionExpired = $isExpired
                        body = $errBody
                    }
                    break
                } catch {
                    Write-Host "[SAP Proxy Error] $($_.Exception.Message)" -ForegroundColor Red
                    $resultObj = @{
                        ok = $false
                        status = 500
                        error = $_.Exception.Message
                        body = ""
                    }
                    break
                }
            }

            $outJson = $resultObj | ConvertTo-Json -Depth 6 -Compress
            $outBytes = [System.Text.Encoding]::UTF8.GetBytes($outJson)
            $res.ContentType = "application/json; charset=utf-8"
            $res.ContentLength64 = $outBytes.Length
            $res.OutputStream.Write($outBytes, 0, $outBytes.Length)
            $res.Close()
            return
        }

        $res.StatusCode = 404
        $res.Close()
    } catch {
        if ($_.Exception.Message -notmatch "network name is no longer available|connection was closed|operation was aborted|client disconnected") {
            Write-Host "Worker request error: $_" -ForegroundColor Red
        }
    }
}

$activeJobs = New-Object System.Collections.Generic.List[object]

while ($listener.IsListening) {
    try {
        $context = $listener.GetContext()
        # Clean up finished runspace jobs so memory never grows
        for ($ji = $activeJobs.Count - 1; $ji -ge 0; $ji--) {
            if ($activeJobs[$ji].Handle.IsCompleted) {
                try { $activeJobs[$ji].Ps.EndInvoke($activeJobs[$ji].Handle) } catch {}
                try { $activeJobs[$ji].Ps.Dispose() } catch {}
                $activeJobs.RemoveAt($ji)
            }
        }
        $reqPs = [powershell]::Create()
        $reqPs.RunspacePool = $httpPool
        [void]$reqPs.AddScript($handleHttpRequest).AddArgument($context).AddArgument($scriptDir).AddArgument($sharedState)
        $asyncHandle = $reqPs.BeginInvoke()
        $activeJobs.Add([pscustomobject]@{ Ps = $reqPs; Handle = $asyncHandle })
    } catch {
        if ($_.Exception.Message -notmatch "network name is no longer available|connection was closed|operation was aborted|client disconnected") {
            Write-Host "Server accept loop error: $_" -ForegroundColor Red
        }
    }
}
