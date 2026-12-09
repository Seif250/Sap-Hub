param(
    [int]$Port = 8787,
    [switch]$SkipLiveSap,
    [string[]]$LiveStudentIds = @("0061330599", "0061767519", "0061766514", "0061754255", "0061761149", "0061766551", "0061773693", "0061320021")
)

$ErrorActionPreference = "Stop"
$passCount = 0
$failCount = 0

function Report-Check([string]$Group, [string]$Name, [bool]$Passed, [string]$Detail = "") {
    if ($Passed) {
        $script:passCount++
        Write-Host ("  [PASS] [{0}] {1}{2}" -f $Group, $Name, $(if ($Detail) { " -> $Detail" } else { "" })) -ForegroundColor Green
    } else {
        $script:failCount++
        Write-Host ("  [FAIL] [{0}] {1}{2}" -f $Group, $Name, $(if ($Detail) { " -> $Detail" } else { "" })) -ForegroundColor Red
    }
}

function Parse-SapNumberPs([string]$Raw) {
    if ([string]::IsNullOrWhiteSpace($Raw)) { return 0.0 }
    $s = ($Raw -replace '[\u00a0\s]', '').Trim()
    if (-not $s -or $s -match '^empty$') { return 0.0 }
    $neg = $false
    if ($s.StartsWith("(") -and $s.EndsWith(")")) { $neg = $true; $s = $s.Substring(1, $s.Length - 2).Trim() }
    if ($s.EndsWith("-")) { $neg = $true; $s = $s.Substring(0, $s.Length - 1).Trim() }
    elseif ($s.StartsWith("-")) { $neg = $true; $s = $s.Substring(1).Trim() }
    elseif ($s.StartsWith("+")) { $s = $s.Substring(1).Trim() }

    if ($s -match ',\d{1,2}$') {
        $s = ($s -replace '\.', '') -replace ',', '.'
    } else {
        $s = $s -replace ',', ''
    }
    $val = 0.0
    if ([double]::TryParse($s, [System.Globalization.NumberStyles]::Any, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$val)) {
        $r = [Math]::Round($val, 2)
        if ($neg -and $r -ne 0) { return -$r } else { return $r }
    }
    return 0.0
}

function Parse-Fpl9HtmlPs([string]$Html) {
    $res = @{
        open = 0.0; debit = 0.0; credit = 0.0; totalPaidNet = 0.0
        currency = "EGP"; isCredit = $false; isDebt = $false; isSettled = $true
        noPostingsYet = $false; hasTotalRow = $false; fetchedFromSap = $false
        payments = @(); openItems = @(); lineCount = 0
    }
    if ([string]::IsNullOrWhiteSpace($Html)) { return $res }
    $dec = [System.Net.WebUtility]::HtmlDecode($Html)
    if ($dec -notmatch 'wnd\[0\]/usr/lbl\[\d+,\d+\]' -and $dec -match 'No\s+items\s+selected') {
        $res.noPostingsYet = $true; $res.hasTotalRow = $true; $res.fetchedFromSap = $true
        return $res
    }

    $rowsMap = @{}
    $cellMatches = [regex]::Matches($dec, '<div\b([^>]*\bct="AL([TI])"[^>]*)>([\s\S]*?)</div>')
    foreach ($m in $cellMatches) {
        $attrs = $m.Groups[1].Value
        if ($attrs -match 'lsAbapList__image--type') { continue }
        $sidM = [regex]::Match($attrs, '"SID"\s*:\s*"wnd\[0\]/usr/lbl\[(\d+),(\d+)\]"')
        if (-not $sidM.Success) { continue }
        $col = [int]$sidM.Groups[1].Value
        $row = [int]$sidM.Groups[2].Value
        $isTot = $attrs -match 'urColorTotal'
        $isSub = $attrs -match 'SubTotal'
        $txt = (($m.Groups[3].Value -replace '<[^>]+>', '') -replace '[\u00a0\s]+', ' ').Trim()
        if ($txt -eq 'Empty') { $txt = '' }
        $icon = ''
        if ($m.Groups[2].Value -eq 'I' -and $attrs -match '\btitle="([^"]+)"') { $icon = $Matches[1].Trim() }
        if (-not $txt -and -not $icon -and -not $isTot) { continue }
        if (-not $rowsMap.ContainsKey($row)) { $rowsMap[$row] = [System.Collections.Generic.List[object]]::new() }
        $rowsMap[$row].Add([pscustomobject]@{ col = $col; row = $row; text = $txt; icon = $icon; isTotal = $isTot; isSub = $isSub })
    }

    function Get-ColVal($cells, [int]$targetCol, [int]$tolL = 3, [int]$tolR = 4) {
        $best = $null; $bestD = 999
        foreach ($c in $cells) {
            if ($c.col -ge ($targetCol - $tolL) -and $c.col -le ($targetCol + $tolR)) {
                $d = [Math]::Abs($c.col - $targetCol)
                if ($d -lt $bestD -and ($c.text -or $c.icon)) { $best = $c; $bestD = $d }
            }
        }
        return $best
    }

    $payGroups = @{}
    $openList = @()
    $lineCount = 0
    $hdrRow = 11

    foreach ($rNum in ($rowsMap.Keys | Sort-Object)) {
        $rCells = $rowsMap[$rNum]
        $joined = ($rCells | ForEach-Object { $_.text }) -join ' | '
        if ($joined -match '\bPosted\b' -and $joined -match '\bDebit\b|\bCredit\b') { $hdrRow = $rNum; continue }
        if ($rCells | Where-Object { $_.isTotal }) {
            $res.hasTotalRow = $true
            $dC = Get-ColVal $rCells 82 4 5
            $cC = Get-ColVal $rCells 94 4 5
            $oC = Get-ColVal $rCells 106 4 5
            if ($dC -and $dC.text) { $res.debit += [Math]::Abs((Parse-SapNumberPs $dC.text)) }
            if ($cC -and $cC.text) { $res.credit += [Math]::Abs((Parse-SapNumberPs $cC.text)) }
            if ($oC -and $oC.text) { $res.open += (Parse-SapNumberPs $oC.text) }
            continue
        }
        if ($rNum -le $hdrRow) { continue }
        if ($rCells | Where-Object { $_.isSub }) { continue }

        $posted = (Get-ColVal $rCells 6 2 3).text
        $docNo = (Get-ColVal $rCells 176 2 4).text
        $debStr = (Get-ColVal $rCells 82 4 5).text
        $credStr = (Get-ColVal $rCells 94 4 5).text
        $openStr = (Get-ColVal $rCells 106 4 5).text
        if (-not $posted -and -not $docNo -and -not $debStr -and -not $credStr -and -not $openStr) { continue }
        if ($posted -and $posted -notmatch '^\d{2}[./-]\d{2}[./-]\d{4}$' -and -not $debStr -and -not $credStr) { continue }

        $lineCount++
        $debV = [Math]::Abs((Parse-SapNumberPs $debStr))
        $credV = [Math]::Abs((Parse-SapNumberPs $credStr))
        $openV = Parse-SapNumberPs $openStr
        $feeTxt = (Get-ColVal $rCells 142 2 8).text
        $dt = (Get-ColVal $rCells 163 1 2).text
        $main = (Get-ColVal $rCells 166 1 2).text
        $subT = (Get-ColVal $rCells 171 1 2).text
        $course = (Get-ColVal $rCells 26 2 10).text

        if ([Math]::Abs($openV) -ge 0.01) { $openList += [pscustomobject]@{ course = $course; open = $openV } }
        if ($main -eq '9PAY' -or $subT -eq 'PAYM' -or $feeTxt -match '^(?:Payment|Down\s*payment|Refund)' -or $dt -in @('CP', 'CS')) {
            $k = if ($docNo) { $docNo } else { "${posted}_${rNum}" }
            if (-not $payGroups.ContainsKey($k)) {
                $payGroups[$k] = @{ docNo = $k; dt = $dt; date = $posted; credit = 0.0; debit = 0.0 }
            }
            $payGroups[$k].credit += $credV
            $payGroups[$k].debit += $debV
        }
    }

    if (-not $res.hasTotalRow -and $lineCount -gt 0) {
        $res.open = [Math]::Round(($openList | Measure-Object -Property open -Sum).Sum, 2)
    }

    $payList = @()
    foreach ($g in $payGroups.Values) {
        $net = [Math]::Round($g.credit - $g.debit, 2)
        if ([Math]::Abs($net) -ge 0.01) {
            $payList += [pscustomobject]@{ docNo = $g.docNo; dt = $g.dt; date = $g.date; netAmount = $net }
        }
    }
    $res.payments = $payList
    $res.openItems = $openList
    $res.lineCount = $lineCount
    $res.totalPaidNet = [Math]::Round((($payList | Measure-Object -Property netAmount -Sum).Sum), 2)
    $res.isCredit = $res.open -lt -0.009
    $res.isDebt = $res.open -gt 0.009
    $res.isSettled = (-not $res.isCredit) -and (-not $res.isDebt)
    $res.fetchedFromSap = $res.hasTotalRow -or ($lineCount -gt 0)
    return $res
}

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  SAP Student Hub - Automated Verification Suite" -ForegroundColor Cyan
Write-Host "  Browser UI Runner: http://localhost:$Port/tests.html" -ForegroundColor Gray
Write-Host "=================================================================" -ForegroundColor Cyan

# -------------------------------------------------------------------------
# 1. Server, Assets, Cache-Buster Sync & JS Syntax Integrity
# -------------------------------------------------------------------------
Write-Host "`n[1/3] Checking Local Server, Static Assets & Code Integrity..." -ForegroundColor Yellow
try {
    $ping = Invoke-RestMethod -Uri "http://localhost:$Port/api/ping" -TimeoutSec 5
    Report-Check "Server" "/api/ping endpoint healthy" ([bool]$ping.ok) "status=$($ping.status)"
} catch {
    Report-Check "Server" "/api/ping endpoint healthy" $false $_.Exception.Message
}

$assets = @(
    "index.html", "styles.css", "sap-client.js", "sap-reg-client.js",
    "sap-service.js", "sap-reg-service.js", "bc-kb.js", "ui-kit.js",
    "app-screens.js", "booking-modal.js", "app.js", "test-suite.js", "tests.html"
)
$indexHtml = ""
foreach ($asset in $assets) {
    try {
        $resp = Invoke-WebRequest -Uri "http://localhost:$Port/$asset" -UseBasicParsing -TimeoutSec 5
        if ($asset -eq "index.html") { $indexHtml = $resp.Content }
        Report-Check "Assets" "GET /$asset" ($resp.StatusCode -eq 200 -and $resp.Content.Length -gt 50) "$($resp.Content.Length) bytes"
    } catch {
        Report-Check "Assets" "GET /$asset" $false $_.Exception.Message
    }
}

$vers = [regex]::Matches($indexHtml, '\?v=([0-9.]+)') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
Report-Check "Integrity" "Unified cache-buster version across index.html" ($vers.Count -eq 1) "v=$($vers -join ',')"

$sapClientTxt = Get-Content (Join-Path $PSScriptRoot "sap-client.js") -Raw
$sapServiceTxt = Get-Content (Join-Path $PSScriptRoot "sap-service.js") -Raw
$bcKbTxt = Get-Content (Join-Path $PSScriptRoot "bc-kb.js") -Raw
$appTxt = Get-Content (Join-Path $PSScriptRoot "app.js") -Raw
$bookingModalTxt = Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw
$sapRegClientTxt = Get-Content (Join-Path $PSScriptRoot "sap-reg-client.js") -Raw
$appScreensTxt = Get-Content (Join-Path $PSScriptRoot "app-screens.js") -Raw

Report-Check "Integrity" "sap-client.js exports FPL9 payment receipt parser" ($sapClientTxt -match 'totalPaidNet' -and $sapClientTxt -match 'mapPaymentDocType')
Report-Check "Integrity" "sap-service.js uses tall 9800px FPL9 viewport & WebGUI session cleanup" ($sapServiceTxt -match '~webguiUserAreaHeight=9800' -and $sapServiceTxt -match '~WEBGUI_EXIT=X')
Report-Check "Integrity" "bc-kb.js blocks unplaced A0 header from inventing Beg A" ($bcKbTxt -match 'hasCompletedPTWithoutLevel' -and $bcKbTxt -notmatch 'hasAnyBegBooking \|\| /\^A0')
Report-Check "Integrity" "app.js renders interactive AccountBalanceCard on Balance hover" ($appTxt -match 'function AccountBalanceCard' -and $appTxt -match 'openBalHover')
Report-Check "Integrity" "booking-modal.js supports drag, 8-way resize, minimize & maximize" ($bookingModalTxt -match 'startHeaderDrag' -and $bookingModalTxt -match 'startResize' -and $bookingModalTxt -match 'toggleMinimize' -and $bookingModalTxt -match 'toggleMaximize')
Report-Check "Integrity" "sap-reg-client.js enforces strict 24h-batch & post-attendance Rebook filter" ($sapRegClientTxt -match 'recordAgentReservationBatch' -and $sapRegClientTxt -match 'highestAttendedOrBookedTermSeq' -and $sapRegClientTxt -match 'MAX_REBOOK_AGE_DAYS')
Report-Check "Integrity" "BookingHistory & DetailsModal restrict Rebook strictly to rebookableKeys" ($appTxt -match 'rebookKeys\.has\(rowRebookKey\)' -and $appScreensTxt -match 'onRebook && canRebook')
Report-Check "Integrity" "sap-client.js preserves full >12KB last row in parseBookingHistoryScreen" ($sapClientTxt -match 'tbodyEnd = decodedXml\.indexOf\("</tbody>"' -and $sapClientTxt -match 'reStrict')
Report-Check "Integrity" "sap-reg-client.js strips pseudoHidden screen-reader spans & fixes WebAssistant table ID" ($sapRegClientTxt -match 'pseudoHidden' -and $sapRegClientTxt -match 'Date in Format YYYYMMDD' -and $sapRegClientTxt -match 'headerLevel')
Report-Check "Integrity" "app-screens.js cross-references FPL9 receipts & shows clear 4-card booking details" ($appScreensTxt -match 'fpl9Match' -and $appScreensTxt -match 'describeActor' -and $appScreensTxt -match 'Online Self-Booking')
Report-Check "Integrity" "app-screens.js properly imports isConsultation from UIKit & calls zero hooks after early return" ($appScreensTxt -match 'const \{[^}]*\bisConsultation\b[^}]*\} = global\.UIKit' -and $appScreensTxt -notmatch 'siblingBookings = useMemo')
Report-Check "Integrity" "sap-reg-service.js serializes fetchRegistrationRowDetails with withRegLock & local detailSession" ((Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw) -match 'function withRegLock' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw) -match 'detailSession\.cookie = cookie' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw) -notmatch 'regSession\.cookie = cookie')
Report-Check "Integrity" "app-screens.js imports isWaitlistBooking from UIKit & renders Check Seats UI" ($appScreensTxt -match 'const \{[^}]*\bisWaitlistBooking\b[^}]*\} = global\.UIKit' -and $appScreensTxt -match 'onCheckSeats' -and $appScreensTxt -match 'Check Seats' -and $appScreensTxt -match 'Waitlist')
Report-Check "Integrity" "bc-kb.js implements B1/B2 8-term dualBandSummary & excludes waitlist from progression" ($bcKbTxt -match 'dualBandSummary' -and $bcKbTxt -match 'isDualBand \? 8 : 4' -and $bcKbTxt -match 'waitlistExcludedCount')
Report-Check "Integrity" "sap-reg-service.js exports checkClassSeatAvailability & styles.css defines pill-purple" (((Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw) -match 'checkClassSeatAvailability') -and ((Get-Content (Join-Path $PSScriptRoot "styles.css") -Raw) -match '\.pill-purple\b'))
Report-Check "Integrity" "UI text is English-only & removes Waitlist Arabic suffix across app-screens, booking-modal, and app.js" ((Get-Content (Join-Path $PSScriptRoot "app-screens.js") -Raw -Encoding UTF8) -notmatch '[\u0600-\u06FF]' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -notmatch '[\u0600-\u06FF]' -and (Get-Content (Join-Path $PSScriptRoot "app.js") -Raw -Encoding UTF8) -notmatch 'advisorNoteAr' -and (Get-Content (Join-Path $PSScriptRoot "app.js") -Raw -Encoding UTF8) -notmatch '\u063A\u064A\u0631 \u062D\u0627\u0636\u0631')
Report-Check "Integrity" "app.js defaults BookingHistory & RecentBookings to Start descending with parseBookingActionMs tie-break" ($appTxt -match 'useState\(\{ key: "start", dir: -1 \}\)' -and $appTxt -match 'function parseBookingActionMs' -and $appTxt -notmatch 'studySeqRank' -and $appTxt -match 'r\.bookingTime')
Report-Check "Integrity" "ui-kit.js defines clock/plus icons & Check Seats is restricted to Waitlist only" ((Get-Content (Join-Path $PSScriptRoot "ui-kit.js") -Raw -Encoding UTF8) -match '\bclock:' -and (Get-Content (Join-Path $PSScriptRoot "app.js") -Raw -Encoding UTF8) -match 'showSeatCheckBtn = Boolean\(!isCons && onCheckSeats && isWL\)' -and $appScreensTxt -match '!isConsultType && isWaitlistRow && onCheckSeats')
Report-Check "Integrity" "6-month attendance gap triggers New PT Required across bc-kb, ui-kit, app, and booking-modal" ((Get-Content (Join-Path $PSScriptRoot "bc-kb.js") -Raw -Encoding UTF8) -match 'function extractCourseEndDate' -and (Get-Content (Join-Path $PSScriptRoot "bc-kb.js") -Raw -Encoding UTF8) -match 'needsNewPTDueToInactivity' -and (Get-Content (Join-Path $PSScriptRoot "ui-kit.js") -Raw -Encoding UTF8) -match 'New PT Required \(6M\+ Gap\)' -and (Get-Content (Join-Path $PSScriptRoot "app.js") -Raw -Encoding UTF8) -match 'needsNewPTDueToInactivity' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -match 'needsNewPTDueToInactivity')
Report-Check "Integrity" "bc-kb.js & sap-reg-client.js match Waiting list registration in isWaitlistBooking" ($bcKbTxt -match 'wait\(\?:ing\)\?' -and $sapRegClientTxt -match 'wait\(\?:ing\)\?' -and $bcKbTxt -notmatch '/wait\\s\*list/' -and $sapRegClientTxt -notmatch '/wait\\s\*list/')
Report-Check "Integrity" "V_LIST seat capacity parser handles nested tables & displays Remain/Max seats" ($sapRegClientTxt -match 'DEFAULT_VLIST_HEADER_MAP' -and $sapRegClientTxt -match 'function parseVListHeaders' -and $sapRegClientTxt -match 'function parseSapIntCapacity' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'parseVListHeaders' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -match 'c\.maxCapacity')
Report-Check "Integrity" "Per-child booking workspaces, sibling slot matching & live streaming performance (v10.0)" ($sapRegClientTxt -match 'function buildClassSlotKeys' -and $sapRegClientTxt -match 'function computeSiblingScheduleMatches' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'onPartialClasses' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'prefetchGuardians' -and (Get-Content (Join-Path $PSScriptRoot "sap-service.js") -Raw -Encoding UTF8) -match 'currentBookings' -and $appTxt -match 'bookingWorkspaces' -and $appTxt -match 'otherChildrenWorkspaces' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -match 'savedWorkspace' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -match 'Same Slot')
Report-Check "Integrity" "Max-5 Recent LRU with >5 group retention, no numbers on pills, & strict sibling-only header switcher (v10.1)" ($sapRegClientTxt -match 'function updateRecentStudentsList' -and $sapRegClientTxt -match 'function resolveSiblingGroupMembers' -and $appTxt -match 'familyGroups' -and $appTxt -match 'onPickRecent' -and $appTxt -match 'siblingIds\.has' -and $appTxt -notmatch 'studentNumber\.slice\(-4\)' -and (Get-Content (Join-Path $PSScriptRoot "booking-modal.js") -Raw -Encoding UTF8) -match 'Siblings:')
Report-Check "Integrity" "Bounded memory pruning across fpl9Cache, scheduleCache, regDetailsCache & seatCheckMap (v10.2)" ($sapServiceTxt -match 'MAX_FPL9_CACHE' -and $sapServiceTxt -match 'pruneBalanceCache' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'MAX_SCHEDULE_CACHE' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'setBoundedScheduleCache' -and $appTxt -match 'setRegDetailsCache\(\(prev\)' -and $appTxt -match 'setSeatCheckMap\(\(prev\)' -and $appTxt -match 'Svc\.pruneBalanceCache')
Report-Check "Integrity" "SAP connection speed, live control IDs & HTTP 500 recovery across server.ps1, sap-client.js, sap-service.js, sap-reg-service.js & app.js (v10.4)" ((Get-Content (Join-Path $PSScriptRoot "server.ps1") -Raw -Encoding UTF8) -match 'MaxServicePointIdleTime = 35000' -and (Get-Content (Join-Path $PSScriptRoot "server.ps1") -Raw -Encoding UTF8) -match 'ConnectionLeaseTimeout' -and (Get-Content (Join-Path $PSScriptRoot "server.ps1") -Raw -Encoding UTF8) -match 'CreateRunspacePool\(4, 96\)' -and (Get-Content (Join-Path $PSScriptRoot "server.ps1") -Raw -Encoding UTF8) -match 'Connection: close' -and $sapClientTxt -match 'firstName:\s*"WDAA"' -and $sapClientTxt -match 'lastName:\s*"WDD4"' -and $sapServiceTxt -match 'function prewarmSession' -and $sapServiceTxt -match 'function isSessionStale' -and $sapServiceTxt -notmatch 'scheduleBackgroundReturnToSearch' -and (Get-Content (Join-Path $PSScriptRoot "sap-reg-service.js") -Raw -Encoding UTF8) -match 'clearSession\(\)' -and $sapServiceTxt -match 'Promise\.race\(\[fpl9Promise' -and $appTxt -match 'Svc\.prewarmSession')

# -------------------------------------------------------------------------
# 2. Core FPL9 Number & Accounting Unit Checks
# -------------------------------------------------------------------------
Write-Host "`n[2/3] Running FPL9 Number & Payment Grouping Unit Tests..." -ForegroundColor Yellow
Report-Check "Unit" "European format 24.400,00 -> 24400" ((Parse-SapNumberPs "24.400,00") -eq 24400)
Report-Check "Unit" "European trailing minus 1.633,00- -> -1633" ((Parse-SapNumberPs "1.633,00-") -eq -1633)
Report-Check "Unit" "English format 24,400.00 -> 24400" ((Parse-SapNumberPs "24,400.00") -eq 24400)
Report-Check "Unit" "English negative -1,774.50 -> -1774.5" ((Parse-SapNumberPs "-1,774.50") -eq -1774.5)
Report-Check "Unit" "'No items selected' screen handled as settled (0 EGP)" ((Parse-Fpl9HtmlPs '<span id="wnd[0]/sbar_msg-txt">No items selected</span>').noPostingsYet -eq $true)

# -------------------------------------------------------------------------
# 3. Live SAP FPL9 End-to-End Integration Tests
# -------------------------------------------------------------------------
if (-not $SkipLiveSap) {
    Write-Host "`n[3/3] Running Live SAP FPL9 Account Balance & Payment History Checks..." -ForegroundColor Yellow
    $cookieObj = $null
    try { $cookieObj = Invoke-RestMethod -Uri "http://localhost:$Port/api/get-cookies" -TimeoutSec 5 } catch {}

    if (-not $cookieObj -or -not $cookieObj.hasCookie) {
        Write-Host "  [SKIP] No active SAP cookie synced on server; skipping live SAP checks." -ForegroundColor DarkYellow
    } else {
        $origin = "https://prd-sap.sms.britishcouncil.org"
        $svgEnc = [uri]::EscapeDataString("$origin/sap/public/icmandir/its/ls/theming/UR/c2/sap_fiori_3/svg/libs/SAPGUI-icons.svg")
        $ci = "ClientWidth=2600;ClientHeight=10000;ScreenOrientation=landscape;ThemedLayoutPaddingTop=16;ThemedLayoutPaddingBottom=16;ThemedLayoutPaddingLeft=48;ThemedLayoutPaddingRight=48;ThemedTableRowHeightStandard=33;ThemedScrollbarDimension=17;ThemedDocumentBackgroundColor=rgb(247, 247, 247);ThemedSvgLibs=$svgEnc;ThemedRasterHeight=32;ThemedRasterWidth=10;ThemedAbapListRasterHeight=27;ThemedAbapListRasterWidth=8;sapthemecat=3;ThemeID=sap_fiori_3;SapThemeID=sap_fiori_3;DeviceType=DESKTOP;Platform=Windows;ThemedTableRowHeight=25;sapurisfioritheme=1;theme=sap_fiori_3;sapbasetheme=sap_fiori_3;ThemedValueHelpWidth=1080;ThemedValueHelpHeight=700;~webguiScreenWidth=2600;~webguiScreenHeight=10000;~webguiUserAreaWidth=2500;~webguiUserAreaHeight=9800"

        foreach ($sId in $LiveStudentIds) {
            $cleanId = $sId.PadLeft(10, '0')
            try {
                $fpl9InitUrl = "$origin/sap/bc/gui/sap/its/webgui?%7etransaction=*APB_LPD_CALL_B_I_TXN%20P_ROLE%3dFPM_NAV_2%3bP_APPL%3dYOU_CAN_ALSO%3bP_TCODE%3dFPL9%3bP_SELSCR%3dX%3bP_PRGRAM%3dSAPLFKL9%3bP_DYNNR%3d0100%3bP_OKCODE%3d%3bP_ENCMTH%3d%3bP_OBJECT%3dFKKL1-GPART%252521${cleanId}%3bP_CTO%3dEA%3bDYNP_OKCODE%3donli%3b&~nosplash=1&sap-language=EN&sap-client=100"
                $s1 = Invoke-RestMethod -Uri "http://localhost:$Port/api/sap" -Method POST -ContentType "application/json; charset=utf-8" -Body (@{ url = $fpl9InitUrl; method = "GET"; cookie = $cookieObj.cookie } | ConvertTo-Json)
                $html1 = [string]$s1.body
                $mMoin = [regex]::Match($html1, 'moin\s*[:=]\s*["'']([A-F0-9]+)["'']', 'IgnoreCase')
                $mPath = [regex]::Match($html1, 'startParam\s*:\s*[''"]~path=([^''"]+)[''"]', 'IgnoreCase')
                if (-not $mPath.Success) { $mPath = [regex]::Match($html1, '(/sap\([^)]+\)/bc/gui/sap/its/webgui)', 'IgnoreCase') }

                if ($mMoin.Success -and $mPath.Success) {
                    $moin = $mMoin.Groups[1].Value
                    $wgPath = $mPath.Groups[1].Value.TrimEnd('/')
                    $step2Url = "$origin$wgPath/state/ur"
                    $step2Body = "moin=$moin&~RG_WEBGUI=X&sap-statistics=true&~path=$wgPath&" + ($ci -replace ';', '&') + "&~ci_result=$ci"
                    $s2 = Invoke-RestMethod -Uri "http://localhost:$Port/api/sap" -Method POST -ContentType "application/json; charset=utf-8" -Body (@{ url = $step2Url; method = "POST"; cookie = $cookieObj.cookie; body = $step2Body } | ConvertTo-Json)
                    try {
                        $null = Invoke-RestMethod -Uri "http://localhost:$Port/api/sap" -Method POST -ContentType "application/json; charset=utf-8" -Body (@{ url = "$step2Url?~singleTransaction=1"; method = "POST"; cookie = $cookieObj.cookie; body = "moin=$moin&~WEBGUI_EXIT=X" } | ConvertTo-Json) -TimeoutSec 5
                    } catch {}

                    $parsed = Parse-Fpl9HtmlPs ([string]$s2.body)
                    $rcptSummary = if ($parsed.payments.Count -gt 0) {
                        ($parsed.payments | ForEach-Object { "#$($_.docNo)=$($_.netAmount)EGP($($_.dt))" }) -join ", "
                    } elseif ($parsed.noPostingsYet) {
                        "No postings yet"
                    } else {
                        "0 receipts"
                    }
                    $info = "Open=$($parsed.open) EGP | NetPaid=$($parsed.totalPaidNet) EGP ($($parsed.payments.Count) receipts: $rcptSummary) | Rows=$($parsed.lineCount)"
                    Report-Check "Live FPL9" "Student $cleanId" ([bool]$parsed.fetchedFromSap) $info
                } else {
                    Report-Check "Live FPL9" "Student $cleanId handshake" $false "No moin/path (check if SAP cookie expired)"
                }
            } catch {
                Report-Check "Live FPL9" "Student $cleanId fetch" $false $_.Exception.Message
            }
        }
    }
}

Write-Host "`n=================================================================" -ForegroundColor Cyan
if ($failCount -eq 0) {
    Write-Host ("  ALL {0} CHECKS PASSED SUCCESSFULLY!" -f $passCount) -ForegroundColor Green
    exit 0
} else {
    Write-Host ("  COMPLETED: {0} PASSED, {1} FAILED" -f $passCount, $failCount) -ForegroundColor Red
    exit 1
}
