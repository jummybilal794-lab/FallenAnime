# sync-videos.ps1
# Script to synchronize videos from Animexin.dev using RSS feed or sitemap crawling.

param(
    [int]$MaxPages = 5,
    [switch]$Full = $false,
    [int]$Limit = 500
)

$videosPath = Join-Path $PSScriptRoot "videos.json"
$logPath = Join-Path $PSScriptRoot "sync.log"
$userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
$sources = @(
    @{
        name = "Animexin"
        feedUrl = "https://animexin.dev/feed/"
        sitemapUrl = "https://animexin.dev/sitemap.xml"
        sitemapPattern = 'https://animexin\.dev/post-sitemap\d*\.xml'
        baseUrl = "https://animexin.dev/"
    }
)

# Clear or create sync.log at start
New-Item -Path $logPath -ItemType File -Force | Out-Null

function Log-Message($msg, $level = "info") {
    $timestamp = Get-Date -Format "HH:mm:ss"
    $prefix = "[$timestamp]"
    if ($level -eq "warning") {
        $prefix = "[$timestamp] [Warning]"
    } elseif ($level -eq "error") {
        $prefix = "[$timestamp] [Error]"
    }
    
    $line = "$prefix $msg"
    
    # Write to console
    if ($level -eq "error") {
        [Console]::Error.WriteLine($line)
    } elseif ($level -eq "warning") {
        Write-Warning $line
    } else {
        Write-Host $line
    }
    
    # Append to sync.log
    Add-Content -Path $logPath -Value $line -Encoding utf8
}

function Test-ValidImageBytes([byte[]]$bytes) {
    if (-not $bytes -or $bytes.Length -lt 100) { return $false }
    $isJpg = ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8 -and $bytes[2] -eq 0xFF)
    $isPng = ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4E -and $bytes[3] -eq 0x47)
    $isGif = ($bytes[0] -eq 0x47 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46)
    $isWebp = ($bytes.Length -ge 12 -and $bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46 -and $bytes[3] -eq 0x46 -and $bytes[8] -eq 0x57 -and $bytes[9] -eq 0x45 -and $bytes[10] -eq 0x42 -and $bytes[11] -eq 0x50)
    $isAvif = ($bytes.Length -ge 12 -and $bytes[4] -eq 0x66 -and $bytes[5] -eq 0x74 -and $bytes[6] -eq 0x79 -and $bytes[7] -eq 0x70)
    return ($isJpg -or $isPng -or $isGif -or $isWebp -or $isAvif)
}

function Test-ValidImageFile([string]$filePath) {
    if (-not (Test-Path $filePath -PathType Leaf)) { return $false }
    try {
        $bytes = [System.IO.File]::ReadAllBytes($filePath)
        return (Test-ValidImageBytes $bytes)
    } catch {
        return $false
    }
}

function Download-VerifiedThumbnail([string]$imgUrl, [string]$destPath, [string]$ua) {
    try {
        $resp = Invoke-WebRequest -Uri $imgUrl -UseBasicParsing -TimeoutSec 15 -Headers @{ 'User-Agent' = $ua; 'Referer' = 'https://animexin.dev/' }
        $ct = "$($resp.Headers['Content-Type'])"
        if ($ct -and $ct -notmatch 'image/|octet-stream') { return $false }
        $bytes = $null
        if ($resp.RawContentStream -and $resp.RawContentStream.Length -gt 0) {
            $resp.RawContentStream.Position = 0
            $ms = New-Object System.IO.MemoryStream
            $resp.RawContentStream.CopyTo($ms)
            $bytes = $ms.ToArray()
        } elseif ($resp.Content -is [byte[]]) {
            $bytes = $resp.Content
        }
        if (Test-ValidImageBytes $bytes) {
            [System.IO.File]::WriteAllBytes($destPath, $bytes)
            return $true
        }
    } catch {}
    return $false
}

function Get-Episode-Key($title) {
    # 1. Clean title of branding and html
    $t = $title -replace '<[^>]+>', ''
    $t = $t -replace '\s*[-–]\s*AnimeXin(\.dev)?', ''
    $t = $t -replace '\s*Subtitle\s*[-–]\s*AnimeXin(\.dev)?', ''
    $t = $t -replace '\s*[-–]\s*Lucifer\s*Donghua', ''
    $t = $t -replace '\s*Lucifer\s*Donghua', ''
    $t = $t.Trim()
    
    # 2. Extract series name and episode number
    $cleanTitle = $t -replace '\[\d+\]', ''
    
    # Extract episode number
    $epNum = ""
    if ($cleanTitle -match '(?i)(?:Episode|Ep)\s*(\d+)') {
        $epNum = $Matches[1]
    }
    
    # Extract base series name
    $seriesName = $cleanTitle
    if ($cleanTitle -match '(?i)(.*?)\s*(?:Episode|Ep)\s*\d+') {
        $seriesName = $Matches[1].Trim()
    }
    
    # Normalize series name
    $normalizedSeries = $seriesName.ToLower()
    $normalizedSeries = $normalizedSeries -replace '\[[^\]]+\]', '' # remove [...]
    $normalizedSeries = $normalizedSeries -replace '\([^\)]+\)', '' # remove (...)
    $normalizedSeries = $normalizedSeries -replace '[^\w\s]', '' # remove special chars
    $normalizedSeries = [regex]::Replace($normalizedSeries, '\s+', ' ').Trim()
    
    if ($normalizedSeries -and $epNum) {
        $normEp = [int]$epNum
        return "${normalizedSeries}_ep${normEp}"
    }
    return $null
}

function Get-Episode-Key-Unified($title, $link) {
    if ($title) {
        $key = Get-Episode-Key $title
        if ($key) { return $key }
    }
    
    if ($link) {
        $slug = $link.Replace("https://animexin.dev/", "").Replace("https://luciferdonghua.in/", "").Replace("/", "")
        $cleanSlug = $slug -replace '-(?:lucifer-donghua|indonesia-english-sub|indonesia|english-sub|english|subtitle|sub)$', ''
        $cleanSlug = $cleanSlug -replace '-lucifer-donghua', ''
        $cleanSlug = $cleanSlug -replace '-indonesia.*', ''
        $cleanSlug = $cleanSlug -replace '-english.*', ''
        $cleanSlug = $cleanSlug -replace '-sub.*', ''
        
        $epNum = ""
        if ($cleanSlug -match '(?:episode|ep)-(\d+)') {
            $epNum = $Matches[1]
        }
        
        $seriesName = $cleanSlug
        if ($cleanSlug -match '(.*?)-(?:episode|ep)-\d+') {
            $seriesName = $Matches[1]
        }
        
        $normalizedSeries = $seriesName.Replace("-", " ").ToLower().Trim()
        $normalizedSeries = $normalizedSeries -replace '[^\w\s]', ''
        $normalizedSeries = [regex]::Replace($normalizedSeries, '\s+', ' ').Trim()
        
        if ($normalizedSeries -and $epNum) {
            $normEp = [int]$epNum
            return "${normalizedSeries}_ep${normEp}"
        }
    }
    return $null
}

Log-Message "=========================================="
Log-Message "Starting Video Sync: $(Get-Date)"
Log-Message "Mode: $(if ($Full) { 'Deep Sync (Sitemaps)' } else { 'Incremental Sync (RSS)' })"
Log-Message "=========================================="

# 1. Load existing videos (preferring canonical catalog.json so remote syncs are never overwritten by stale local videos.json)
$catalogPath = Join-Path $PSScriptRoot "catalog.json"
$videos = @()
if (Test-Path $catalogPath) {
    try {
        $jsonContent = Get-Content $catalogPath -Raw -Encoding utf8
        if (-not [string]::IsNullOrWhiteSpace($jsonContent)) {
            $videos = ConvertFrom-Json $jsonContent
        }
    } catch {
        Log-Message "Failed to parse catalog.json: $_" "warning"
        $videos = @()
    }
} elseif (Test-Path $videosPath) {
    try {
        $jsonContent = Get-Content $videosPath -Raw -Encoding utf8
        if (-not [string]::IsNullOrWhiteSpace($jsonContent)) {
            $videos = ConvertFrom-Json $jsonContent
        }
        if ($videos.Count -gt 0) {
            Log-Message "catalog.json not found. Generating initial catalog.json..."
            $catalog = foreach ($v in $videos) {
                [PSCustomObject]@{
                    title      = $v.title
                    link       = $v.link
                    pubDate    = $v.pubDate
                    categories = $v.categories
                    thumbnail  = $v.thumbnail
                }
            }
            $catalogJson = $catalog | ConvertTo-Json -Compress -Depth 5
            $utf8NoBomInit = New-Object System.Text.UTF8Encoding($false)
            [System.IO.File]::WriteAllText($catalogPath, $catalogJson, $utf8NoBomInit)
            Log-Message "Initial catalog.json generated successfully."
        }
    } catch {
        Log-Message "Failed to parse videos.json, starting fresh. Error: $_" "warning"
        $videos = @()
    }
}

Log-Message "Loaded $($videos.Count) existing videos from local database."

# 1b. De-duplicate existing database entries (keeping the first one, which is the newest/preferred)
$deduplicatedVideos = @()
$seenKeys = @{}
$duplicateCount = 0
foreach ($v in $videos) {
    if ($v.title) {
        $key = Get-Episode-Key $v.title
        if ($key) {
            if ($seenKeys.ContainsKey($key)) {
                $duplicateCount++
                continue # Skip this duplicate entry!
            }
            $seenKeys[$key] = $true
        }
    }
    $deduplicatedVideos += $v
}

if ($duplicateCount -gt 0) {
    Log-Message "Cleaned up $duplicateCount duplicate episode entries from the database."
    $videos = $deduplicatedVideos
    
    # Save the cleaned database back to files
    $videosJson = $videos | ConvertTo-Json -Depth 5
    [System.IO.File]::WriteAllText($videosPath, $videosJson, [System.Text.Encoding]::UTF8)
    
    $catalog = foreach ($v in $videos) {
        [PSCustomObject]@{
            title      = $v.title
            link       = $v.link
            pubDate    = $v.pubDate
            categories = $v.categories
            thumbnail  = $v.thumbnail
        }
    }
    $catalogJson = $catalog | ConvertTo-Json -Compress -Depth 5
    [System.IO.File]::WriteAllText($catalogPath, $catalogJson, [System.Text.Encoding]::UTF8)
}

# Create a lookup set for existing links for O(1) checks
$existingLinks = @{}
$existingKeys = @{}
foreach ($v in $videos) {
    if ($v.link) {
        $existingLinks[$v.link] = $true
    }
    if ($v.title) {
        $key = Get-Episode-Key $v.title
        if ($key) {
            $existingKeys[$key] = $v
        }
    }
}

$newItems = @()
$candidateLinks = @{}

if ($Full) {
    # 3. Deep Sync: Fetch URLs from sitemaps
    foreach ($source in $sources) {
        Log-Message "Fetching sitemap index from: $($source.sitemapUrl)"
        try {
            $sitemapWeb = Invoke-WebRequest -Uri $source.sitemapUrl -UseBasicParsing -UserAgent $userAgent -TimeoutSec 15
            $sitemapXml = $sitemapWeb.Content
            $postSitemaps = [regex]::Matches($sitemapXml, $source.sitemapPattern) | ForEach-Object { $_.Value } | Sort-Object {
                if ($_ -match 'post-sitemap(\d+)\.xml') { [int]$Matches[1] } else { 0 }
            } -Descending
            
            Log-Message "[$($source.name)] Found $($postSitemaps.Count) sitemap pages (ordered newest first). Checking for missing episodes..."
            
            $urlsToScrape = @()
            foreach ($sitemapUrl in $postSitemaps) {
                Log-Message "[$($source.name)] Checking sitemap: $sitemapUrl"
                try {
                    $subWeb = Invoke-WebRequest -Uri $sitemapUrl -UseBasicParsing -UserAgent $userAgent -TimeoutSec 15
                    $subXml = $subWeb.Content
                    
                    $rawUrlBlocks = [regex]::Matches($subXml, '(?s)<url>(.*?)</url>')
                    $urlBlocks = @($rawUrlBlocks)
                    [array]::Reverse($urlBlocks)
                    foreach ($block in $urlBlocks) {
                        $blockHtml = $block.Groups[1].Value
                        $loc = ""
                        $lastmod = ""
                        if ($blockHtml -match '(?s)<loc>([^<]+)</loc>') {
                            $loc = $Matches[1].Trim()
                        }
                        if ($blockHtml -match '(?s)<lastmod>([^<]+)</lastmod>') {
                            $lastmod = $Matches[1].Trim()
                        }
                        
                        if ($loc -and $loc -ne $source.baseUrl) {
                            if (-not $candidateLinks.ContainsKey($loc)) {
                                $candidateLinks[$loc] = $true
                                $urlsToScrape += @{
                                    link = $loc
                                    pubDate = $lastmod
                                    title = "" # Will extract from HTML
                                }
                            }
                        }
                    }
                } catch {
                    Log-Message "[$($source.name)] Failed to fetch sitemap page ${sitemapUrl}: $_" "warning"
                }
            }
            
            Log-Message "[$($source.name)] Total candidate URLs found: $($urlsToScrape.Count)"
            $newItems += $urlsToScrape
        } catch {
            Log-Message "[$($source.name)] Failed to fetch sitemap index: $_" "warning"
        }
    }
} else {
    # 3. Incremental Sync: Scan pages 1 to 10 of Animexin directly
    Log-Message "[Animexin] Scanning recent release pages 1 to 10..."
    for ($page = 1; $page -le 10; $page++) {
        $url = if ($page -eq 1) { "https://animexin.dev/" } else { "https://animexin.dev/page/$page/" }
        Log-Message "[Animexin] Fetching release page $page from: $url"
        try {
            $resp = $null
            for ($attempt = 1; $attempt -le 2; $attempt++) {
                try {
                    $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -UserAgent $userAgent -TimeoutSec 25
                    break
                } catch {
                    if ($attempt -eq 2) { throw }
                    Start-Sleep -Seconds 2
                }
            }
            $matches = [regex]::Matches($resp.Content, '<a[^>]+href="(https://animexin\.dev/[^"/]+/?)"[^>]+title="([^"]+)"')
            $pageCount = 0
            foreach ($m in $matches) {
                $link = $m.Groups[1].Value.Trim()
                $title = $m.Groups[2].Value.Trim()
                if ($link -match '/blog/|/anime/|/genre/|/category/|/season/|/author/|-information/?$|/information/?$') { continue }
                if (($link -match 'episode|sub|-movie-|-ova-|-special-|-part-') -and -not $candidateLinks.ContainsKey($link)) {
                    $candidateLinks[$link] = $true
                    $newItems += [PSCustomObject]@{
                        link = $link
                        title = $title
                        pubDate = ""
                    }
                    $pageCount++
                }
            }
            Log-Message "[Animexin] Found $pageCount episode links on page $page."
        } catch {
            Log-Message "[Animexin] Failed to fetch release page ${page}: $_" "warning"
        }
    }
    
    # 3b. Active Series Gap-Detection: Scan episodelist of ongoing/popular anime
    Log-Message "[Animexin] Checking active series episodic lists for any missing intermediate releases..."
    $seedCandidates = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($item in $newItems) {
        if ($item.link -and $item.link -like "*animexin.dev*") {
            $null = $seedCandidates.Add($item.link)
        }
    }
    $topCount = 0
    foreach ($v in $videos) {
        if ($v.link -and $v.link -like "*animexin.dev*") {
            $null = $seedCandidates.Add($v.link)
            $topCount++
            if ($topCount -ge 25) { break }
        }
    }
    
    $seriesChecked = 0
    foreach ($seedUrl in $seedCandidates) {
        if ($seriesChecked -ge 20) { break }
        try {
            $seedResp = Invoke-WebRequest -Uri $seedUrl -UseBasicParsing -UserAgent $userAgent -TimeoutSec 10
            if ($seedResp.Content -match '(?s)<div class="episodelist">(.*?)</div>\s*</div>') {
                $eLinks = [regex]::Matches($Matches[1], '<a\s+href="([^"]+)"') | ForEach-Object { $_.Groups[1].Value.Trim() }
                $gapFound = 0
                foreach ($el in $eLinks) {
                    if ($el -and -not $existingLinks.ContainsKey($el) -and -not $candidateLinks.ContainsKey($el)) {
                        $candidateLinks[$el] = $true
                        $newItems += [PSCustomObject]@{
                            link = $el
                            title = ""
                            pubDate = ""
                        }
                        $gapFound++
                    }
                }
                if ($gapFound -gt 0) {
                    Log-Message "[Animexin] Discovered $gapFound missing episode(s) from series list of: $seedUrl"
                }
            }
            $seriesChecked++
        } catch {}
    }
}

# Filter to genuinely missing items
$filteredNewItems = @()
foreach ($item in $newItems) {
    if (-not $existingLinks.ContainsKey($item.link)) {
        # Check for title key duplicate
        $key = if ($item.title) { Get-Episode-Key $item.title } else { Get-Episode-Key-Unified "" $item.link }
        if ($key -and $existingKeys.ContainsKey($key)) {
            $existingVal = $existingKeys[$key]
            if ($item.link -like "*animexin.dev*" -and $existingVal.link -like "*luciferdonghua.in*") {
                Log-Message "Found Animexin item for existing Lucifer Donghua episode: $($item.link). Allowing overwrite!"
                $filteredNewItems += $item
                continue
            }
            continue
        }
        $filteredNewItems += $item
    }
}
$newItems = $filteredNewItems

# Apply Limit if set
if ($Limit -gt 0 -and $newItems.Count -gt $Limit) {
    Log-Message "Limiting crawl to $Limit new episodes (out of $($newItems.Count) total missing)."
    $newItems = $newItems[0..($Limit-1)]
}

# 3. Deduplicate new items prioritizing Animexin over Lucifer Donghua
$dedupedNewItems = @()
$seenNewKeys = @{}

# First pass: Add all Animexin items to ensure they are prioritized and seen first
foreach ($item in $newItems) {
    if ($item.link -like "*animexin.dev*") {
        $key = Get-Episode-Key-Unified $item.title $item.link
        if ($key) {
            $seenNewKeys[$key] = $true
        }
        $dedupedNewItems += $item
    }
}

# Second pass: Add Lucifer Donghua items only if their key has not been seen in Animexin
foreach ($item in $newItems) {
    if ($item.link -like "*luciferdonghua.in*") {
        $key = Get-Episode-Key-Unified $item.title $item.link
        if ($key) {
            if (-not $seenNewKeys.ContainsKey($key)) {
                $seenNewKeys[$key] = $true
                $dedupedNewItems += $item
            } else {
                Log-Message "Prioritizing Animexin version; discarding Lucifer Donghua duplicate for: $($item.title) / $($item.link)"
            }
        } else {
            # If no key could be parsed, keep it to be safe
            $dedupedNewItems += $item
        }
    }
}

$newItems = $dedupedNewItems

if ($newItems.Count -eq 0) {
    Log-Message "No new episodes found. Database is up to date."
    exit 0
}

Log-Message "Found $($newItems.Count) new episodes to scrape."

# Checkpoint Save Function
function Save-Database($newVideos) {
    if ($newVideos.Count -eq 0) { return }
    
    $newObjects = foreach ($v in $newVideos) {
        [PSCustomObject]$v
    }
    
    $catalogPath = Join-Path $PSScriptRoot "catalog.json"
    if (Test-Path $catalogPath) {
        try {
            $jsonContent = Get-Content $catalogPath -Raw -Encoding utf8
            if (-not [string]::IsNullOrWhiteSpace($jsonContent)) {
                $originalVideos = ConvertFrom-Json $jsonContent
            } else {
                $originalVideos = @()
            }
        } catch {
            $originalVideos = @()
        }
    } elseif (Test-Path $videosPath) {
        try {
            $jsonContent = Get-Content $videosPath -Raw -Encoding utf8
            if (-not [string]::IsNullOrWhiteSpace($jsonContent)) {
                $originalVideos = ConvertFrom-Json $jsonContent
            } else {
                $originalVideos = @()
            }
        } catch {
            $originalVideos = @()
        }
    } else {
        $originalVideos = @()
    }
    # Deduplicate old Lucifer Donghua episodes replaced by new Animexin ones
    $cleanOriginals = @()
    $episodesDir = Join-Path $PSScriptRoot "episodes"
    foreach ($orig in $originalVideos) {
        $shouldKeep = $true
        if ($orig.title -and $orig.link -like "*luciferdonghua.in*") {
            $origKey = Get-Episode-Key $orig.title
            if ($origKey) {
                foreach ($newV in $newObjects) {
                    if ($newV.link -like "*animexin.dev*") {
                        $newKey = Get-Episode-Key $newV.title
                        if ($newKey -eq $origKey) {
                            Log-Message "Overwriting existing Lucifer Donghua version with new Animexin version for: $($newV.title)"
                            $shouldKeep = $false
                            $slug = $orig.link.Replace("https://luciferdonghua.in/", "").Replace("/", "")
                            if ($slug) {
                                $oldEpFile = Join-Path $episodesDir "$slug.json"
                                if (Test-Path $oldEpFile) {
                                    Remove-Item -Path $oldEpFile -Force
                                    Log-Message "Deleted Lucifer Donghua JSON file: $oldEpFile"
                                }
                            }
                            break
                        }
                    }
                }
            }
        }
        if ($shouldKeep) {
            $cleanOriginals += $orig
        }
    }
    $originalVideos = $cleanOriginals
    
    $existingMergedLinks = @{}
    foreach ($v in $originalVideos) {
        if ($v.link) { $existingMergedLinks[$v.link] = $true }
    }
    
    $filteredNew = @()
    foreach ($v in $newObjects) {
        if (-not $existingMergedLinks.ContainsKey($v.link)) {
            $filteredNew = @($v) + $filteredNew # Keep newest first when merging
        }
    }
    
    if ($filteredNew.Count -gt 0) {
        $updatedVideos = @($filteredNew) + $originalVideos
        try {
            $updatedJson = $updatedVideos | ConvertTo-Json -Depth 5
            [System.IO.File]::WriteAllText($videosPath, $updatedJson, [System.Text.Encoding]::UTF8)
            Log-Message "Checkpoint: Saved $($filteredNew.Count) new items to videos.json (Total database: $($updatedVideos.Count) items)."
            
            # Save individual episode files
            $episodesDir = Join-Path $PSScriptRoot "episodes"
            if (-not (Test-Path $episodesDir)) {
                New-Item -ItemType Directory -Path $episodesDir -Force | Out-Null
            }
            foreach ($v in $filteredNew) {
                if ($v.link) {
                    $slug = $v.link.Replace("https://animexin.dev/", "").Replace("https://luciferdonghua.in/", "").Replace("/", "")
                    if ($slug) {
                        $epFile = Join-Path $episodesDir "$slug.json"
                        $epData = [PSCustomObject]@{
                            title = $v.title
                            link = $v.link
                            description = $v.description
                            mirrors = $v.mirrors
                            downloads = $v.downloads
                        }
                        $json = $epData | ConvertTo-Json -Depth 10
                        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
                        [System.IO.File]::WriteAllText($epFile, $json, $utf8NoBom)
                    }
                }
            }
            
            # Generate and save lightweight catalog.json (minified)
            $catalog = foreach ($v in $updatedVideos) {
                [PSCustomObject]@{
                    title      = $v.title
                    link       = $v.link
                    pubDate    = $v.pubDate
                    categories = $v.categories
                    thumbnail  = $v.thumbnail
                }
            }
            $catalogJson = $catalog | ConvertTo-Json -Compress -Depth 5
            $catalogPath = Join-Path $PSScriptRoot "catalog.json"
            $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
            [System.IO.File]::WriteAllText($catalogPath, $catalogJson, $utf8NoBom)
            Log-Message "Checkpoint: Generated and saved catalog.json (Size: $(([System.IO.FileInfo]$catalogPath).Length / 1KB -as [int]) KB)."
        } catch {
            Log-Message "Error writing checkpoint database: $_" "error"
        }
    }
}

# 4. Scrape details for each new episode
$newVideosList = @()
$count = 0
$uncommittedVideos = @()

foreach ($item in $newItems) {
    $count++
    
    try {
        # Fetch page HTML
        $webRequest = Invoke-WebRequest -Uri $item.link -UseBasicParsing -UserAgent $userAgent -TimeoutSec 15
        $html = $webRequest.Content
        
        # Extract title if not present in sitemap item
        $title = ""
        if ($item.title) {
            $title = $item.title
        } elseif ($html -match '(?s)<h1 class="entry-title">\s*(.*?)\s*</h1>') {
            $title = $Matches[1].Trim()
        } elseif ($html -match '(?s)<meta property="og:title" content="([^"]+)"') {
            $title = $Matches[1].Trim()
        }
        
        # Clean title (remove html tags if any and branding suffixes)
        if ($title) {
            $title = $title -replace '<[^>]+>', ''
            $title = $title -replace '\s*[-–]\s*AnimeXin(\.dev)?', ''
            $title = $title -replace '\s*Subtitle\s*[-–]\s*AnimeXin(\.dev)?', ''
            $title = $title -replace '\s*[-–]\s*Lucifer\s*Donghua', ''
            $title = $title -replace '\s*Lucifer\s*Donghua', ''
            $title = $title.Trim()
        } else {
            $title = "Episode (No Title)"
        }
        
        # Check for title key duplicate (in case sitemap gave us different link for existing title)
        $key = Get-Episode-Key $title
        if ($key -and $existingKeys.ContainsKey($key)) {
            $existingVal = $existingKeys[$key]
            if ($item.link -like "*animexin.dev*" -and $existingVal.link -like "*luciferdonghua.in*") {
                Log-Message "Allowing Animexin scrape for existing Lucifer Donghua episode: $title"
            } else {
                Log-Message "Skipping duplicate episode by title key: $title"
                continue
            }
        }
        
        Log-Message "[$count/$($newItems.Count)] Scraping: $title"
        Log-Message "URL: $($item.link)"
        
        # Extract OpenGraph Image (thumbnail) with fallbacks for Yoast SEO changes
        $thumbnail = ""
        if ($html -match '<meta property="og:image" content="([^"]+)"') {
            $thumbnail = $Matches[1]
        } elseif ($html -match 'class="[^"]*wp-post-image[^"]*"\s+alt="[^"]*"\s+decoding="[^"]*"\s+fetchpriority="[^"]*"\s+src="([^"]+)"') {
            $thumbnail = $Matches[1]
        } elseif ($html -match '<img[^>]+class="[^"]*wp-post-image[^"]*"[^>]+src="([^"]+)"') {
            $thumbnail = $Matches[1]
        } elseif ($html -match '<img[^>]+src="([^"]+)"[^>]+class="[^"]*wp-post-image[^"]*"') {
            $thumbnail = $Matches[1]
        } elseif ($html -match '(?s)<div class="thumb">\s*<img src="([^"]+)"') {
            $thumbnail = $Matches[1]
        }
        
        if ($thumbnail) {
            $rawThumbName = $thumbnail.Split('/')[-1].Split('?')[0]
            $extPart = [System.IO.Path]::GetExtension($rawThumbName)
            $stemPart = ([System.IO.Path]::GetFileNameWithoutExtension($rawThumbName)) -replace '[^a-zA-Z0-9._-]', '_' -replace '^[_-]+|[_-]+$', ''
            if (-not $stemPart -or $stemPart -notmatch '[a-zA-Z0-9]') {
                $stemPart = (($item.link.TrimEnd('/')).Split('/')[-1]) -replace '-episode-\d+.*$', '' -replace '[^a-zA-Z0-9._-]', '_'
            }
            if (-not $extPart -or $extPart -notmatch '^\.(jpg|jpeg|png|webp|gif|avif)$') { $extPart = '.jpg' }
            $thumbFilename = "$stemPart$extPart"
            if ($thumbFilename) {
                $thumbnailsDir = Join-Path $PSScriptRoot "thumbnails"
                if (-not (Test-Path $thumbnailsDir)) { New-Item -ItemType Directory -Path $thumbnailsDir -Force | Out-Null }
                # Reuse canonical filename casing if file already exists (prevents Linux/GitHub Pages 404 case mismatches)
                $existingExact = Get-ChildItem -Path $thumbnailsDir -File | Where-Object { $_.Name -ieq $thumbFilename } | Select-Object -First 1
                if ($existingExact) {
                    $thumbFilename = $existingExact.Name
                }
                $targetFile = Join-Path $thumbnailsDir $thumbFilename
                if ((Test-Path $targetFile) -and -not (Test-ValidImageFile $targetFile)) {
                    Remove-Item $targetFile -Force -ErrorAction SilentlyContinue
                }
                if (-not (Test-Path $targetFile)) {
                    $downloaded = Download-VerifiedThumbnail $thumbnail $targetFile $userAgent
                    if (-not $downloaded) {
                        $altUrl = $thumbnail -replace 'animexin\.vip', 'animexin.dev'
                        if ($altUrl -ne $thumbnail) {
                            $downloaded = Download-VerifiedThumbnail $altUrl $targetFile $userAgent
                        }
                    }
                    if ($downloaded) {
                        $thumbnail = "thumbnails/$thumbFilename"
                    }
                } else {
                    $thumbnail = "thumbnails/$thumbFilename"
                }
            }
        }
        
        # Extract Select class="mirror" dropdown options
        $mirrors = @()
        if ($html -match '(?s)<select class="mirror"[^>]*>(.*?)</select>') {
            $selectContent = $Matches[1]
            $optionMatches = [regex]::Matches($selectContent, '(?s)<option value="([^"]+)" data-index="(\d+)">\s*(.*?)\s*</option>')
            
            foreach ($m in $optionMatches) {
                $base64Val = $m.Groups[1].Value.Trim()
                $index = $m.Groups[2].Value
                $label = $m.Groups[3].Value.Trim()
                
                if ($base64Val) {
                    try {
                        $embedHtml = ""
                        $embedUrl = ""
                        if ($base64Val.StartsWith("http://") -or $base64Val.StartsWith("https://")) {
                            Log-Message "Fetching mirror subpage: $base64Val"
                            $subWebRequest = Invoke-WebRequest -Uri $base64Val -UseBasicParsing -UserAgent $userAgent -TimeoutSec 10
                            $subHtml = $subWebRequest.Content
                            if ($subHtml -match '(?s)<iframe[^>]+src=\"([^\"]+)\"') {
                                $embedUrl = $Matches[1]
                                if ($embedUrl.StartsWith("//")) {
                                    $embedUrl = "https:" + $embedUrl
                                }
                                $embedHtml = "<iframe src=""$embedUrl"" width=""640"" height=""360"" frameborder=""0"" allowfullscreen></iframe>"
                            }
                        } else {
                            # Decode base64 embed HTML (Animexin method)
                            $bytes = [System.Convert]::FromBase64String($base64Val)
                            $embedHtml = [System.Text.Encoding]::UTF8.GetString($bytes)
                            
                            if ($embedHtml -match 'src="([^"]+)"') {
                                $embedUrl = $Matches[1]
                                if ($embedUrl.StartsWith("//")) {
                                    $embedUrl = "https:" + $embedUrl
                                }
                            }
                        }
                        
                        if ($embedUrl) {
                            $mirrors += @{
                                index = [int]$index
                                label = $label
                                embedHtml = $embedHtml
                                embedUrl = $embedUrl
                            }
                        }
                    } catch {
                        Log-Message "Failed to parse mirror index $index for page $($item.link): $_" "warning"
                    }
                }
            }
        } else {
            Log-Message "No mirror dropdown select found for this page." "warning"
        }
        
        # Parse categories from item (RSS feed)
        $categories = @()
        if ($item.category) {
            $catItems = @()
            if ($item.category -is [array]) {
                $catItems = $item.category
            } else {
                $catItems = @($item.category)
            }
            foreach ($cat in $catItems) {
                $val = ""
                if ($cat -is [System.Xml.XmlElement]) {
                    $val = $cat.InnerText
                } elseif ($cat -is [string]) {
                    $val = $cat
                } elseif ($cat) {
                    $val = $cat.ToString()
                }
                if (-not [string]::IsNullOrWhiteSpace($val)) {
                    $categories += $val.Trim()
                }
            }
        }
        
        # Extract categories dynamically from HTML if sitemap was used (categories list is empty)
        if ($categories.Count -eq 0) {
            # 1. Show Name
            if ($html -match '(?s)<a class="series" href="[^"]+"[^>]*>([^<]+)</a>') {
                $showName = $Matches[1].Trim()
                if ($showName) {
                    $categories += $showName
                }
            } elseif ($html -match '(?s)<h2 itemprop="partOfSeries">([^<]+)</h2>') {
                $showName = $Matches[1].Trim()
                if ($showName) {
                    $categories += $showName
                }
            }
            # 2. Genres
            if ($html -match '(?s)<div class="genxed">(.*?)</div>') {
                $genHtml = $Matches[1]
                $genMatches = [regex]::Matches($genHtml, '(?s)<a[^>]* rel="tag">([^<]+)</a>')
                foreach ($gm in $genMatches) {
                    $genText = $gm.Groups[1].Value.Trim()
                    if ($genText -and $genText -notmatch 'Subtitle' -and $genText -notmatch 'Episode') {
                        $categories += $genText
                    }
                }
            }
            # 3. Type
            if ($html -match '(?s)<b>Type:</b>\s*([^<]+)\s*</span>') {
                $typeVal = $Matches[1].Trim()
                if ($typeVal) {
                    $categories += $typeVal
                }
            }
        }
        
        # Parse direct subtitle download links (Mediafire, Terabox, Mirrored)
        $downloads = @()
        if ($html -match '(?s)<div class="mctnx">(.*?)</div>\s*</div>\s*</div>\s*<div class="single-info') {
            $mctnxContent = $Matches[1]
            $divMatches = [regex]::Matches($mctnxContent, '(?s)<div class="soraddlx[^>]*>(.*?)</div>\s*</div>')
            foreach ($divMatch in $divMatches) {
                $divHtml = $divMatch.Groups[1].Value
                $subLang = ""
                if ($divHtml -match '(?s)<div class="sorattlx">\s*<h3>(.*?)</h3>\s*</div>') {
                    $subLang = $Matches[1].Trim()
                }
                
                # Skip VIP
                if ($subLang -match 'VIP' -or $subLang -match 'Membership') {
                    continue
                }
                
                $aMatches = [regex]::Matches($divHtml, '(?s)<a href="([^"]+)"[^>]*>\s*(.*?)\s*</a>')
                foreach ($aMatch in $aMatches) {
                    $url = $aMatch.Groups[1].Value.Trim()
                    $label = $aMatch.Groups[2].Value.Trim()
                    
                    if ($label -and $url -and $label -notmatch 'VIP' -and $label -notmatch 'Membership' -and $url -notmatch 'ko-fi\.com' -and $url -notmatch 'patreon\.com') {
                        $downloads += @{
                            language = $subLang
                            label = $label
                            url = $url
                        }
                    }
                }
            }
        }
        
        # Clean description (remove html tags)
        $desc = ""
        if ($item.description) {
            $descText = $item.description
            if ($item.description -is [System.Xml.XmlElement]) {
                $descText = $item.description.InnerText
            }
            $desc = $descText -replace '<[^>]+>', ''
            $desc = $desc.Trim()
        } elseif ($html -match '(?s)<div class="desc[^>]*>(.*?)</div>') {
            $desc = $Matches[1] -replace '<[^>]+>', ''
            $desc = $desc.Trim()
        }
        
        # Prefer real page publish timestamp so older/gap-filled episodes never jump to the top as "new"
        $pubDate = ""
        if ($html -match '<meta[^>]+property=["'']article:published_time["''][^>]+content=["'']([^"'']+)["'']') {
            $pubDate = $Matches[1]
        } elseif ($html -match '<meta[^>]+content=["'']([^"'']+)["''][^>]+property=["'']article:published_time["'']') {
            $pubDate = $Matches[1]
        } elseif ($html -match '"datePublished"\s*:\s*"([^"]+)"') {
            $pubDate = $Matches[1]
        } elseif ($html -match '<time[^>]+(?:entry-date|published)[^>]+datetime=["'']([^"'']+)["'']') {
            $pubDate = $Matches[1]
        } elseif ($html -match '<time[^>]+datetime=["'']([^"'']+)["'']') {
            $pubDate = $Matches[1]
        } elseif ($item.pubDate) {
            $pubDate = $item.pubDate
        }
        if ([string]::IsNullOrEmpty($pubDate)) {
            $pubDate = (Get-Date -Format "yyyy-MM-ddTHH:mm:ssZ")
        }
        
        # Construct video object
        $videoObj = @{
            title = $title
            link = $item.link
            pubDate = $pubDate
            description = $desc
            categories = $categories
            thumbnail = $thumbnail
            mirrors = $mirrors
            downloads = $downloads
            syncedAt = (Get-Date -Format "yyyy-MM-ddTHH:mm:ssZ")
        }
        
        $key = Get-Episode-Key $title
        if ($key) {
            $existingKeys[$key] = $true
        }
        
        $uncommittedVideos = @($videoObj) + $uncommittedVideos
        Log-Message "Success: Scraped $($mirrors.Count) mirrors and $($downloads.Count) download links."
        
        # Periodic Save Checkpoint (every 20 items)
        if ($uncommittedVideos.Count -ge 20) {
            Save-Database $uncommittedVideos
            $uncommittedVideos = @()
        }
    } catch {
        Log-Message "Failed to scrape page $($item.link): $_" "error"
    }
    
    # Brief pause to avoid rate limiting
    Start-Sleep -Milliseconds 150
}

# Final DB write
if ($uncommittedVideos.Count -gt 0) {
    Save-Database $uncommittedVideos
}

Log-Message "=========================================="
Log-Message "Sync Completed: $(Get-Date)"
Log-Message "=========================================="
