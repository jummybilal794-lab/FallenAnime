# generate-sitemap.ps1
# Generates SEO-indexable query URLs (no #hash fragments) for Anime series, Anime latest episodes, and Donghua episodes.

$videosPath = Join-Path $PSScriptRoot "videos.json"
$catalogPath = Join-Path $PSScriptRoot "catalog.json"
$animeSeriesDir = Join-Path $PSScriptRoot "anime\series"
$sitemapPath = Join-Path $PSScriptRoot "sitemap.xml"
$baseUrl = "https://fallenanime.xyz/"

if (Test-Path $catalogPath) {
    Write-Host "Reading catalog.json to generate sitemap..."
    $rawJson = Get-Content -Raw -Path $catalogPath -Encoding utf8
    $videos = ConvertFrom-Json $rawJson
} elseif (Test-Path $videosPath) {
    Write-Host "catalog.json not found. Reading videos.json to generate sitemap..."
    $rawJson = Get-Content -Raw -Path $videosPath -Encoding utf8
    $videos = ConvertFrom-Json $rawJson
} else {
    Write-Warning "Neither catalog.json nor videos.json was found. Cannot generate sitemap."
    exit 1
}

function Format-W3CDate($dateValue, [string]$fallbackIso) {
    if (-not $dateValue) { return $fallbackIso }
    if ($dateValue -is [DateTime]) { return $dateValue.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }
    if ($dateValue -is [DateTimeOffset]) { return $dateValue.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }
    $dateText = "$dateValue".Trim()
    if ($dateText -match '(\d{2})/(\d{2})/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})') {
        return "$($Matches[3])-$($Matches[1])-$($Matches[2])T$($Matches[4]):$($Matches[5]):$($Matches[6])Z"
    }
    try {
        return ([DateTimeOffset]::Parse($dateText)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    } catch {}
    return $fallbackIso
}

$sb = New-Object System.Text.StringBuilder(2000000)
[void]$sb.AppendLine('<?xml version="1.0" encoding="UTF-8"?>')
[void]$sb.AppendLine('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
[void]$sb.AppendLine("  <url>`n    <loc>$baseUrl</loc>`n    <changefreq>daily</changefreq>`n    <priority>1.00</priority>`n  </url>")

$nowIso = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$urlCount = 1

# 1. Include all Anime series landing URLs (priority 0.90) using crawlable query params
if (Test-Path $animeSeriesDir) {
    $seriesFiles = Get-ChildItem -Path $animeSeriesDir -Filter '*.json' | Sort-Object Name
    foreach ($sf in $seriesFiles) {
        $slug = [Uri]::EscapeDataString($sf.BaseName)
        $loc = "${baseUrl}?anime=${slug}"
        $dateStr = $sf.LastWriteTimeUtc.ToString("yyyy-MM-ddTHH:mm:ssZ")
        [void]$sb.AppendLine("  <url>`n    <loc>$loc</loc>`n    <lastmod>$dateStr</lastmod>`n    <changefreq>weekly</changefreq>`n    <priority>0.90</priority>`n  </url>")
        $urlCount++
    }
}

# 2. Include Donghua episode URLs using crawlable ?idx= query params (up to total 49,000 URLs max)
$count = $videos.Count
$maxDonghua = [Math]::Min($count, 49000 - $urlCount)
for ($i = 0; $i -lt $maxDonghua; $i++) {
    $v = $videos[$i]
    $loc = "${baseUrl}?idx=$i"
    $dateValue = if ($v.syncedAt) { $v.syncedAt } else { $v.pubDate }
    $dateStr = Format-W3CDate $dateValue $nowIso
    [void]$sb.AppendLine("  <url>`n    <loc>$loc</loc>`n    <lastmod>$dateStr</lastmod>`n    <changefreq>weekly</changefreq>`n    <priority>0.80</priority>`n  </url>")
    $urlCount++
}

[void]$sb.AppendLine("</urlset>")

$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($sitemapPath, $sb.ToString(), $utf8WithoutBom)
Write-Host "Successfully generated sitemap.xml with $urlCount crawlable URLs without UTF-8 BOM."
