# tests/verify.ps1
# Automated regression tests for FallenAnime player (Dailymotion/Referrer) and Sync pipeline

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$failures = @()

function Assert-True($cond, $msg) {
    if (-not $cond) {
        $script:failures += $msg
        Write-Host "[FAIL] $msg" -ForegroundColor Red
    } else {
        Write-Host "[PASS] $msg" -ForegroundColor Green
    }
}

Write-Host "=== 1. Checking index.html Referrer Policy & Cache-Busting ==="
$indexPath = Join-Path $repoRoot 'index.html'
$indexHtml = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
Assert-True ($indexHtml -notmatch '<meta\s+name=["'']referrer["'']\s+content=["'']no-referrer["'']') "index.html must NOT set global meta referrer=no-referrer (breaks Dailymotion embeds)"
Assert-True ($indexHtml -match '<meta\s+name=["'']referrer["'']\s+content=["'']strict-origin-when-cross-origin["'']') "index.html sets strict-origin-when-cross-origin referrer policy"
Assert-True ($indexHtml -match 'app\.js\?v=\d+\.\d+\.\d+') "index.html includes versioned app.js cache-buster"

Write-Host "`n=== 2. Checking app.js Dailymotion Normalization & Referrer Handling ==="
$appJsPath = Join-Path $repoRoot 'app.js'
$appJs = [System.IO.File]::ReadAllText($appJsPath, [System.Text.Encoding]::UTF8)
Assert-True ($appJs -match 'function normalizeMirrorUrl') "app.js defines normalizeMirrorUrl"
Assert-True ($appJs -match 'function prepareEmbedHtml') "app.js defines prepareEmbedHtml"
Assert-True ($appJs -match 'function getIframeReferrerPolicy') "app.js defines getIframeReferrerPolicy"
Assert-True ($appJs -match 'geo\.dailymotion\.com/player/\$\{playerId\}\.html\?video=') "app.js normalizes Dailymotion URLs to geo.dailymotion.com/player/{id}.html"
Assert-True ($appJs -match 'RETIRED_DAILYMOTION_PLAYER_IDS') "app.js replaces retired Dailymotion player IDs (e.g. xaahe)"
Assert-True ($appJs -match "return 'origin'") "app.js sets referrerpolicy='origin' for Dailymotion iframes"
Assert-True ($appJs -match "return 'no-referrer'") "app.js sets referrerpolicy='no-referrer' for Rumble iframes"

Write-Host "`n=== 3. Checking PowerShell Script Syntax (AST Parse) ==="
foreach ($scriptName in @('sync-videos.ps1', 'sync-and-push.ps1', 'generate-sitemap.ps1')) {
    $scriptPath = Join-Path $repoRoot $scriptName
    $tokens = $null
    $parseErrors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors)
    Assert-True ($parseErrors.Count -eq 0) "$scriptName has zero PowerShell syntax errors"
}

Write-Host "`n=== 4. Checking Sync Pipeline Safeguards ==="
$syncVideos = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'sync-videos.ps1'), [System.Text.Encoding]::UTF8)
Assert-True ($syncVideos -notmatch '@\(ConvertFrom-Json') "sync-videos.ps1 does NOT wrap ConvertFrom-Json inside @(...) (prevents Count=1 outer array bug)"
Assert-True ($syncVideos -match 'if \(Test-Path \$catalogPath\)') "sync-videos.ps1 prefers canonical catalog.json on load/save"
Assert-True ($syncVideos -match '-movie-') "sync-videos.ps1 scans non-episode releases (-movie-, -ova-, -special-)"

$syncAndPush = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'sync-and-push.ps1'), [System.Text.Encoding]::UTF8)
Assert-True ($syncAndPush -match 'git rebase --abort') "sync-and-push.ps1 cleans up interrupted rebases automatically"
Assert-True ($syncAndPush -match 'git reset --hard origin/main') "sync-and-push.ps1 recovers automatically if local branch diverges"

Write-Host "`n=== 5. Checking catalog.json Validity ==="
$catalogPath = Join-Path $repoRoot 'catalog.json'
$catalog = Get-Content -Raw -Path $catalogPath -Encoding utf8 | ConvertFrom-Json
Assert-True ($catalog.Count -gt 11000) "catalog.json parses cleanly with $($catalog.Count) items"

Write-Host "`n=== 6. Checking Active Dailymotion Player ID Reachability ==="
if ($appJs -match "DAILYMOTION_PLAYER_ID\s*=\s*'([^']+)'") {
    $playerId = $Matches[1]
    try {
        $dmResp = Invoke-WebRequest -Uri "https://geo.dailymotion.com/player/$playerId.html?video=k2Cb4BheSLUiqqyR2Ix" -UseBasicParsing -TimeoutSec 15 -Headers @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36' }
        Assert-True ($dmResp.StatusCode -eq 200) "Active Dailymotion player '$playerId' returned HTTP $($dmResp.StatusCode) (expected 200)"
    } catch {
        Assert-True $false "Active Dailymotion player '$playerId' request failed: $($_.Exception.Message)"
    }
} else {
    Assert-True $false "Could not locate DAILYMOTION_PLAYER_ID in app.js"
}

if ($failures.Count -gt 0) {
    Write-Host "`nVerification FAILED with $($failures.Count) error(s)." -ForegroundColor Red
    exit 1
}

Write-Host "`nAll verification checks PASSED!" -ForegroundColor Green
exit 0
