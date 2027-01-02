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
Assert-True ($appJs -match "return 'origin'") "app.js sets referrerpolicy='origin' for Dailymotion/YouTube iframes"
Assert-True ($appJs -match "return 'no-referrer'") "app.js sets referrerpolicy='no-referrer' for Rumble iframes"
Assert-True ($appJs -match 'function isDeadMirrorHost' -and $appJs -match 'seekplayer\\\.vip' -and $appJs -match 'vtbe\\\.to') "app.js filters dead mirror hosts (fembed, sbbrisk, seekplayer.vip, vtbe.to)"
Assert-True (-not ($appJs -match 'getSeriesNameFromTitle\(|extractEpisodeNumber\(')) "app.js does not call undefined Donghua analytics helpers"

Write-Host "`n=== 3. Checking PowerShell Script Syntax (AST Parse) ==="
foreach ($scriptName in @('sync-videos.ps1', 'sync-anime.ps1', 'sync-and-push.ps1', 'generate-sitemap.ps1')) {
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

Write-Host "`n=== 5. Checking catalog.json, Thumbnails & Episode JSON Integrity ==="
$catalogPath = Join-Path $repoRoot 'catalog.json'
$catalog = Get-Content -Raw -Path $catalogPath -Encoding utf8 | ConvertFrom-Json
Assert-True ($catalog.Count -gt 11000) "catalog.json parses cleanly with $($catalog.Count) items"

$thumbsDir = Join-Path $repoRoot 'thumbnails'
$corruptThumbs = 0
foreach ($f in (Get-ChildItem -Path $thumbsDir -File)) {
    $hdr = [System.IO.File]::ReadAllBytes($f.FullName)
    $ok = ($hdr.Length -ge 12) -and (
        ($hdr[0] -eq 0xFF -and $hdr[1] -eq 0xD8 -and $hdr[2] -eq 0xFF) -or
        ($hdr[0] -eq 0x89 -and $hdr[1] -eq 0x50 -and $hdr[2] -eq 0x4E -and $hdr[3] -eq 0x47) -or
        ($hdr[0] -eq 0x47 -and $hdr[1] -eq 0x49 -and $hdr[2] -eq 0x46) -or
        ($hdr[0] -eq 0x52 -and $hdr[1] -eq 0x49 -and $hdr[2] -eq 0x46 -and $hdr[3] -eq 0x46 -and $hdr[8] -eq 0x57 -and $hdr[9] -eq 0x45 -and $hdr[10] -eq 0x42 -and $hdr[11] -eq 0x50) -or
        ($hdr[4] -eq 0x66 -and $hdr[5] -eq 0x74 -and $hdr[6] -eq 0x79 -and $hdr[7] -eq 0x70)
    )
    if (-not $ok) { $corruptThumbs++ }
}
Assert-True ($corruptThumbs -eq 0) "All thumbnails/ files have valid binary image headers (corrupt=$corruptThumbs)"

$exactThumbSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
foreach ($tf in [System.IO.Directory]::GetFiles($thumbsDir)) {
    [void]$exactThumbSet.Add("thumbnails/$([System.IO.Path]::GetFileName($tf))")
}
$exactEpSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
$epsDir = Join-Path $repoRoot 'episodes'
foreach ($ef in [System.IO.Directory]::GetFiles($epsDir)) {
    [void]$exactEpSet.Add("episodes/$([System.IO.Path]::GetFileName($ef))")
}

$missingThumbRefs = 0
$missingEpJsons = 0
foreach ($item in $catalog) {
    if (-not $item.thumbnail -or -not $item.thumbnail.StartsWith('thumbnails/')) {
        $missingThumbRefs++
    } elseif (-not $exactThumbSet.Contains($item.thumbnail)) {
        $missingThumbRefs++
    }
    if ($item.link) {
        $slug = $item.link.Replace('https://animexin.dev/', '').Replace('https://luciferdonghua.in/', '').TrimEnd('/')
        if (-not $exactEpSet.Contains("episodes/$slug.json")) {
            $missingEpJsons++
        }
    }
}
Assert-True ($missingThumbRefs -eq 0) "Every catalog.json entry resolves to an existing local thumbnail exact case (missing=$missingThumbRefs)"
Assert-True ($missingEpJsons -eq 0) "Every catalog.json entry has a matching episodes/*.json file exact case (missing=$missingEpJsons)"

$animeCatPath = [System.IO.Path]::Combine($repoRoot, 'anime', 'catalog.json')
if (Test-Path $animeCatPath) {
    $animeCat = Get-Content -Raw -Path $animeCatPath -Encoding utf8 | ConvertFrom-Json
    if ($animeCat -isnot [System.Array]) { $animeCat = @($animeCat) }
    Assert-True ($animeCat.Count -gt 0) "anime/catalog.json parses cleanly with $($animeCat.Count) episodes"
    $animeSeriesDir = [System.IO.Path]::Combine($repoRoot, 'anime', 'series')
    $exactAnimeSeriesSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
    if (Test-Path $animeSeriesDir) {
        foreach ($sf in [System.IO.Directory]::GetFiles($animeSeriesDir)) {
            [void]$exactAnimeSeriesSet.Add([System.IO.Path]::GetFileName($sf))
        }
    }
    $missingAnimeSeries = 0
    foreach ($a in $animeCat) {
        if (-not $a.seriesSlug -or -not $exactAnimeSeriesSet.Contains("$($a.seriesSlug).json")) {
            $missingAnimeSeries++
        }
    }
    Assert-True ($missingAnimeSeries -eq 0) "Every anime/catalog.json entry resolves to an existing anime/series/*.json exact case (missing=$missingAnimeSeries)"

    $animeThumbsDir = [System.IO.Path]::Combine($repoRoot, 'anime', 'thumbnails')
    $corruptAnimeThumbs = 0
    $exactAnimeThumbSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
    if (Test-Path $animeThumbsDir) {
        foreach ($tf in [System.IO.Directory]::GetFiles($animeThumbsDir)) {
            $hdr = [System.IO.File]::ReadAllBytes($tf)
            $ok = ($hdr.Length -ge 12) -and (
                ($hdr[0] -eq 0xFF -and $hdr[1] -eq 0xD8 -and $hdr[2] -eq 0xFF) -or
                ($hdr[0] -eq 0x89 -and $hdr[1] -eq 0x50 -and $hdr[2] -eq 0x4E -and $hdr[3] -eq 0x47) -or
                ($hdr[0] -eq 0x47 -and $hdr[1] -eq 0x49 -and $hdr[2] -eq 0x46) -or
                ($hdr[0] -eq 0x52 -and $hdr[1] -eq 0x49 -and $hdr[2] -eq 0x46 -and $hdr[3] -eq 0x46 -and $hdr[8] -eq 0x57 -and $hdr[9] -eq 0x45 -and $hdr[10] -eq 0x42 -and $hdr[11] -eq 0x50)
            )
            if (-not $ok) { $corruptAnimeThumbs++ }
            [void]$exactAnimeThumbSet.Add("anime/thumbnails/$([System.IO.Path]::GetFileName($tf))")
        }
    }
    Assert-True ($corruptAnimeThumbs -eq 0) "All anime/thumbnails/ files have valid binary image headers (corrupt=$corruptAnimeThumbs)"

    $missingAnimeThumbs = 0
    foreach ($a in $animeCat) {
        if (-not $a.thumbnail -or -not $a.thumbnail.StartsWith('anime/thumbnails/') -or -not $exactAnimeThumbSet.Contains($a.thumbnail)) {
            $missingAnimeThumbs++
        }
    }
    Assert-True ($missingAnimeThumbs -eq 0) "Every anime/catalog.json entry resolves to an existing local anime/thumbnails/ file exact case (missing=$missingAnimeThumbs)"
}

Write-Host "`n=== 6. Checking Active Dailymotion Player ID Reachability ==="
if ($appJs -match "DAILYMOTION_PLAYER_ID\s*=\s*'([^']+)'") {
    $playerId = $Matches[1]
    $dmOk = $false
    $dmMsg = ''
    for ($try = 1; $try -le 3; $try++) {
        try {
            $dmResp = Invoke-WebRequest -Uri "https://geo.dailymotion.com/player/$playerId.html?video=k2Cb4BheSLUiqqyR2Ix" -UseBasicParsing -TimeoutSec 15 -Headers @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36' }
            if ($dmResp.StatusCode -eq 200) {
                $dmOk = $true
                $dmMsg = "HTTP 200"
                break
            }
            $dmMsg = "HTTP $($dmResp.StatusCode)"
        } catch {
            $dmMsg = $_.Exception.Message
            Start-Sleep -Seconds 2
        }
    }
    Assert-True $dmOk "Active Dailymotion player '$playerId' reachability check ($dmMsg)"
} else {
    Assert-True $false "Could not locate DAILYMOTION_PLAYER_ID in app.js"
}

if ($failures.Count -gt 0) {
    Write-Host "`nVerification FAILED with $($failures.Count) error(s)." -ForegroundColor Red
    exit 1
}

Write-Host "`nAll verification checks PASSED!" -ForegroundColor Green
exit 0
