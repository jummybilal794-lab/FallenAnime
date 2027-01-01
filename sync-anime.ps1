param(
    [int]$Limit = 80,
    [int]$MaxPagesPerSource = 3,
    [switch]$SyncCompleted,
    [int]$CompletedSeriesLimit = 5,
    [int]$SeriesEpLimit = 30
)

$ErrorActionPreference = 'Continue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repoRoot = $PSScriptRoot
$animeDir = Join-Path $repoRoot 'anime'
$seriesDir = Join-Path $animeDir 'series'
$animeCatalogPath = Join-Path $animeDir 'catalog.json'
$animeThumbsDir = Join-Path $animeDir 'thumbnails'
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

if (-not (Test-Path $animeDir)) { New-Item -ItemType Directory -Path $animeDir -Force | Out-Null }
if (-not (Test-Path $seriesDir)) { New-Item -ItemType Directory -Path $seriesDir -Force | Out-Null }
if (-not (Test-Path $animeThumbsDir)) { New-Item -ItemType Directory -Path $animeThumbsDir -Force | Out-Null }

function Log-Anime([string]$msg) {
    $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Write-Host "[$ts] $msg"
}

function Test-AnimeImageHeader([byte[]]$bytes) {
    if (-not $bytes -or $bytes.Length -lt 512) { return $null }
    if ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8 -and $bytes[2] -eq 0xFF) { return 'jpg' }
    if ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50 -and $bytes[2] -eq 0x4E -and $bytes[3] -eq 0x47) { return 'png' }
    if ($bytes[0] -eq 0x47 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46) { return 'gif' }
    if ($bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46 -and $bytes[3] -eq 0x46 -and $bytes[8] -eq 0x57 -and $bytes[9] -eq 0x45 -and $bytes[10] -eq 0x42 -and $bytes[11] -eq 0x50) { return 'webp' }
    return $null
}

function Save-LocalAnimeThumbnail([string]$slug, [string[]]$candidateUrls, [string]$seriesTitle) {
    if (-not $slug) { return '' }
    foreach ($ext in @('jpg', 'png', 'webp', 'gif')) {
        $existing = Join-Path $animeThumbsDir "$slug.$ext"
        if (Test-Path $existing) {
            try {
                if (Test-AnimeImageHeader ([System.IO.File]::ReadAllBytes($existing))) {
                    return "anime/thumbnails/$slug.$ext"
                }
            } catch {}
        }
    }
    $urls = New-Object System.Collections.ArrayList
    foreach ($u in $candidateUrls) {
        if ($u -and $u -match '^https?://' -and $u -notmatch 'logo|icon|favicon') {
            [void]$urls.Add($u)
            if ($u -match '^https?://i\d+\.wp\.com/(.+)$') {
                [void]$urls.Add(("https://$($Matches[1])" -replace '\?.*$', ''))
            }
        }
    }
    foreach ($u in $urls) {
        try {
            $req = [System.Net.HttpWebRequest]::Create($u)
            $req.Method = 'GET'
            $req.UserAgent = $ua
            $req.Timeout = 12000
            $req.AllowAutoRedirect = $true
            if ($u -match 'animenosub\.to') { $req.Referer = 'https://animenosub.to/' }
            elseif ($u -match 'anitaku\.io') { $req.Referer = 'https://anitaku.io/' }
            $resp = $req.GetResponse()
            $ms = New-Object System.IO.MemoryStream
            $resp.GetResponseStream().CopyTo($ms)
            $bytes = $ms.ToArray()
            $ms.Dispose()
            $resp.Close()
            $ext = Test-AnimeImageHeader $bytes
            if ($ext) {
                [System.IO.File]::WriteAllBytes((Join-Path $animeThumbsDir "$slug.$ext"), $bytes)
                return "anime/thumbnails/$slug.$ext"
            }
        } catch {}
    }
    if ($seriesTitle) {
        try {
            $body = @{
                query     = 'query ($search: String) { Media(search: $search, type: ANIME) { coverImage { extraLarge large } } }'
                variables = @{ search = $seriesTitle }
            } | ConvertTo-Json -Compress
            $al = Invoke-RestMethod -Uri 'https://graphql.anilist.co' -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 8
            $alUrl = if ($al.data.Media.coverImage.extraLarge) { [string]$al.data.Media.coverImage.extraLarge } else { [string]$al.data.Media.coverImage.large }
            if ($alUrl) {
                $wc = New-Object System.Net.WebClient
                $wc.Headers.Add('User-Agent', $ua)
                $bytes = $wc.DownloadData($alUrl)
                $ext = Test-AnimeImageHeader $bytes
                if ($ext) {
                    [System.IO.File]::WriteAllBytes((Join-Path $animeThumbsDir "$slug.$ext"), $bytes)
                    return "anime/thumbnails/$slug.$ext"
                }
            }
        } catch {}
    }
    return ''
}

function Normalize-PlainText([string]$text) {
    if (-not $text) { return '' }
    $decoded = [System.Net.WebUtility]::HtmlDecode($text)
    $decoded = $decoded -replace '<[^>]+>', ''
    return $decoded.Trim()
}

$script:SERIES_SLUG_ALIASES = @{
    'tokyo-revengers-war-of-the-three-titan-arc'                               = 'tokyo-revengers-war-of-the-three-titans-arc'
    'tetsuryou-meet-with-tetsudou-musume'                                      = 'tetsuryo-meet-with-tetsudou-musume'
    'mahou-shoujo-ikusei-keikaku-restart'                                      = 'magical-girl-raising-project-restart'
    'disney-twisted-wonderland-the-animation-season-2-episode-of-savanaclaw'   = 'disney-twisted-wonderland-the-animation-episode-of-savanaclaw'
    'even-though-i-m-a-super-timid-noble-girl-i-accepted-the-bet-from-my-cunning-fianc' = 'even-though-i-m-a-super-timid-noble-girl-i-accepted-the-bet-from-my-cunning-fiance'
    'a-returners-magic-should-be-special-season-2'                             = 'a-returner-s-magic-should-be-special-season-2'
    'im-looking-for-a-zombie'                                                  = 'i-m-looking-for-a-zombie'
    'im-dating-a-dark-summoner'                                                = 'i-m-dating-a-dark-summoner'
    'my-girlfriends-friend'                                                    = 'my-girlfriend-s-friend'
    'so-whats-wrong-with-getting-reborn-as-a-goblin'                           = 'so-what-s-wrong-with-getting-reborn-as-a-goblin'
    'the-worlds-strongest-witch'                                               = 'the-world-s-strongest-witch'
    'uncles-obsession-with-cute-things'                                        = 'uncle-s-obsession-with-cute-things'
}

$script:BLOCKED_SERIES_SLUGS = @{
    'i-m-dating-a-dark-summoner' = $true
    'im-dating-a-dark-summoner'  = $true
}

function Get-AnimeSeriesSlug([string]$seriesName) {
    $s = (Normalize-PlainText $seriesName).ToLowerInvariant()
    $s = $s -replace ("[" + [char]0x2018 + [char]0x2019 + "'``]"), ''
    $s = $s -replace '[^a-z0-9]+', '-'
    $s = $s.Trim('-')
    if (-not $s) { $s = 'anime-series' }
    if ($s.Length -gt 90) { $s = $s.Substring(0, 90).Trim('-') }
    if ($script:SERIES_SLUG_ALIASES.ContainsKey($s)) { return $script:SERIES_SLUG_ALIASES[$s] }
    return $s
}

function Get-AnimeSeriesAndEp([string]$rawTitle, [string]$postUrl) {
    $t = Normalize-PlainText $rawTitle
    $t = $t -replace ("\s*[-" + [char]0x2013 + "]\s*(?:AnimeNosub|Anitaku|Gogoanime).*`$"), ''
    $t = $t -replace '\s+(?:English|Eng)?\s*(?:Subbed|Dubbed|Subtitle|Sub|Dub)(?:\s+\[[^\]]+\])?$', ''
    $t = $t -replace '\s*\[(?:Uncensored|END|End|Final)\]\s*', ' '
    $t = [regex]::Replace($t, '\s+', ' ').Trim()

    $epNum = 0
    $seriesName = $t
    if ($t -match '^(.*?)\s+(?:Episode|Ep\.?)\s+(\d+(?:\.\d+)?)\b.*$') {
        $seriesName = $Matches[1].Trim(' ', '-', ':')
        $epNum = [double]$Matches[2]
    } elseif ($postUrl -match '-episode-(\d+(?:-\d+)?)(?:-|$)') {
        $epNum = [double]($Matches[1] -replace '-', '.')
    }

    if (-not $seriesName) { $seriesName = $t }
    $slug = Get-AnimeSeriesSlug $seriesName
    return [PSCustomObject]@{
        cleanTitle = Normalize-PlainText $rawTitle
        series     = $seriesName
        seriesSlug = $slug
        epNum      = $epNum
    }
}

function Fetch-PageHtml([string]$url, [int]$Retries = 3) {
    for ($attempt = 1; $attempt -le $Retries; $attempt++) {
        try {
            $resp = Invoke-WebRequest -Uri $url -Headers @{ 'User-Agent' = $ua } -UseBasicParsing -TimeoutSec 20
            if ($resp -and $resp.Content) {
                return [string]$resp.Content
            }
        } catch {
            if ($attempt -lt $Retries) {
                Start-Sleep -Milliseconds (400 * $attempt)
            }
        }
    }
    return $null
}

function Extract-WordPressMirrors([string]$html, [string]$defaultLabel) {
    $mirrors = New-Object System.Collections.ArrayList
    $seenUrls = @{}

    if ($html -match '(?s)<select[^>]*class="[^"]*mirror[^"]*"[^>]*>(.*?)</select>') {
        $selectBody = $Matches[1]
        $optMatches = [regex]::Matches($selectBody, '(?s)<option\b([^>]*)>(.*?)</option>')
        foreach ($m in $optMatches) {
            $attrs = $m.Groups[1].Value
            $labelRaw = Normalize-PlainText $m.Groups[2].Value
            if ($attrs -notmatch 'value="([^"]+)"') { continue }
            $val = $Matches[1].Trim()
            if (-not $val -or $val.Length -lt 16) { continue }
            if ($labelRaw -match 'Select Video Server') { continue }

            $embedHtml = ''
            if ($val.StartsWith('http://') -or $val.StartsWith('https://')) {
                $embedHtml = "<iframe src=`"$val`" width=`"100%`" height=`"100%`" frameborder=`"0`" allowfullscreen></iframe>"
            } else {
                try {
                    $bytes = [System.Convert]::FromBase64String($val)
                    $embedHtml = [System.Text.Encoding]::UTF8.GetString($bytes)
                } catch { continue }
            }

            if ($embedHtml -match '(?i)<iframe[^>]+src=["'']([^"'']+)["'']') {
                $embedUrl = $Matches[1].Trim()
                if ($embedUrl.StartsWith('//')) { $embedUrl = "https:$embedUrl" }
                if (-not $embedUrl -or $embedUrl -match 'fembed\.com|sbbrisk\.com|streamsb') { continue }
                if ($seenUrls.ContainsKey($embedUrl)) { continue }
                $seenUrls[$embedUrl] = $true

                $lbl = if ($labelRaw) { $labelRaw } else { $defaultLabel }
                [void]$mirrors.Add([PSCustomObject]@{
                    index     = ($mirrors.Count + 1)
                    label     = $lbl
                    embedHtml = $embedHtml
                    embedUrl  = $embedUrl
                })
            }
        }
    }

    # Direct iframe fallback if mirror dropdown was absent
    if ($mirrors.Count -eq 0) {
        $ifMatches = [regex]::Matches($html, '(?i)<iframe[^>]+src=["''](https?://[^"'']+|//[a-zA-Z0-9][^"'']+)["''][^>]*>')
        foreach ($im in $ifMatches) {
            $u = $im.Groups[1].Value.Trim()
            if ($u.StartsWith('//')) { $u = "https:$u" }
            if ($u -match 'facebook|twitter|histats|disqus|cloudflare|recaptcha|doubleclick|googlesyndication') { continue }
            if ($seenUrls.ContainsKey($u)) { continue }
            $seenUrls[$u] = $true
            [void]$mirrors.Add([PSCustomObject]@{
                index     = ($mirrors.Count + 1)
                label     = $defaultLabel
                embedHtml = "<iframe src=`"$u`" width=`"100%`" height=`"100%`" frameborder=`"0`" allowfullscreen></iframe>"
                embedUrl  = $u
            })
        }
    }
    return ,$mirrors
}

function Try-GetAnimeGgMirrors([string]$seriesSlug, [double]$epNum) {
    $res = New-Object System.Collections.ArrayList
    if ($epNum -le 0) { return $res }
    $epStr = if ([math]::Floor($epNum) -eq $epNum) { [int]$epNum } else { "$epNum" -replace '\.', '-' }
    $url = "https://www.animegg.org/${seriesSlug}-episode-${epStr}"
    try {
        $resp = Invoke-WebRequest -Uri $url -Headers @{ 'User-Agent' = $ua } -UseBasicParsing -TimeoutSec 6
        if ($resp.StatusCode -eq 200 -and $resp.Content) {
            $embMatches = [regex]::Matches([string]$resp.Content, 'href="(/embed/\d+)"|src="(/embed/\d+)"')
            $seen = @{}
            $idx = 1
            foreach ($em in $embMatches) {
                $path = if ($em.Groups[1].Value) { $em.Groups[1].Value } else { $em.Groups[2].Value }
                if (-not $path -or $seen.ContainsKey($path)) { continue }
                $seen[$path] = $true
                $fullUrl = "https://www.animegg.org$path"
                $lbl = if ($idx -eq 1) { 'AnimeGG HD (Sub)' } else { "AnimeGG Mirror $idx" }
                [void]$res.Add([PSCustomObject]@{
                    index     = $idx
                    label     = $lbl
                    embedHtml = "<iframe src=`"$fullUrl`" width=`"100%`" height=`"100%`" frameborder=`"0`" allowfullscreen></iframe>"
                    embedUrl  = $fullUrl
                })
                $idx++
                if ($idx -gt 3) { break }
            }
        }
    } catch {}
    return ,$res
}

# Load existing anime catalog
$existingCatalog = New-Object System.Collections.ArrayList
$existingLinks = @{}
if (Test-Path $animeCatalogPath) {
    try {
        $rawCat = Get-Content -Raw -Path $animeCatalogPath -Encoding utf8
        if (-not [string]::IsNullOrWhiteSpace($rawCat)) {
            $parsedCat = ConvertFrom-Json $rawCat
            if ($parsedCat -is [System.Array]) {
                foreach ($item in $parsedCat) {
                    [void]$existingCatalog.Add($item)
                    if ($item.link) { $existingLinks[$item.link] = $true }
                }
            } elseif ($parsedCat) {
                [void]$existingCatalog.Add($parsedCat)
                if ($parsedCat.link) { $existingLinks[$parsedCat.link] = $true }
            }
        }
    } catch {
        Log-Anime "Failed to parse existing anime/catalog.json: $_"
    }
}

$seriesCache = @{}
function Load-SeriesFile([string]$seriesSlug, [string]$seriesTitle) {
    if ($seriesCache.ContainsKey($seriesSlug)) { return $seriesCache[$seriesSlug] }
    $path = Join-Path $seriesDir "$seriesSlug.json"
    if (Test-Path $path) {
        try {
            $obj = Get-Content -Raw -Path $path -Encoding utf8 | ConvertFrom-Json
            if (-not $obj.episodes) {
                $obj | Add-Member -NotePropertyName episodes -NotePropertyValue @() -Force
            }
            $epList = New-Object System.Collections.ArrayList
            foreach ($e in $obj.episodes) { [void]$epList.Add($e) }
            $obj.episodes = $epList
            $seriesCache[$seriesSlug] = $obj
            return $obj
        } catch {}
    }
    $fresh = [PSCustomObject]@{
        series      = $seriesTitle
        seriesSlug  = $seriesSlug
        thumbnail   = ''
        categories  = @()
        description = ''
        updatedAt   = ''
        episodes    = (New-Object System.Collections.ArrayList)
    }
    $seriesCache[$seriesSlug] = $fresh
    return $fresh
}

$sources = @(
    @{ name = 'animenosub'; base = 'https://animenosub.to'; defaultMirror = 'SUB - Server 1'; seriesPattern = 'https://animenosub\.to/anime/[^"''>]+'; enrichAnimeGG = $true },
    @{ name = 'anitaku';    base = 'https://anitaku.io';    defaultMirror = 'Anitaku HD (Sub)'; seriesPattern = 'https://anitaku\.io/series/[^"''>]+'; enrichAnimeGG = $true }
)

$dirtySeries = @{}
$seriesMetaCache = @{}
$newCatalogCount = 0

foreach ($src in $sources) {
    Log-Anime "Scanning source: $($src.name) ($($src.base))"
    $scrapedForSource = 0

    for ($page = 1; $page -le $MaxPagesPerSource; $page++) {
        if ($scrapedForSource -ge $Limit) { break }
        $apiUrl = "$($src.base)/wp-json/wp/v2/posts?per_page=50&page=$page"
        try {
            $resp = Invoke-WebRequest -Uri $apiUrl -Headers @{ 'User-Agent' = $ua } -UseBasicParsing -TimeoutSec 15
            $posts = ConvertFrom-Json ([string]$resp.Content)
        } catch {
            Log-Anime "  Page $page fetch failed on $($src.name): $_"
            break
        }
        if (-not $posts) { break }
        if ($posts -isnot [System.Array]) { $posts = @($posts) }

        foreach ($post in $posts) {
            if ($scrapedForSource -ge $Limit) { break }
            $postLink = [string]$post.link
            if (-not $postLink) { continue }
            if ($existingLinks.ContainsKey($postLink)) { continue }

            $parsedInfo = Get-AnimeSeriesAndEp ([string]$post.title.rendered) $postLink
            if ($script:BLOCKED_SERIES_SLUGS.ContainsKey($parsedInfo.seriesSlug)) { continue }
            # Skip movies / promos without episode numbers only? Keep all valid anime posts!
            $epHtml = Fetch-PageHtml $postLink
            if (-not $epHtml) { continue }

            $rawMirrors = Extract-WordPressMirrors $epHtml $src.defaultMirror
            $mirrors = New-Object System.Collections.ArrayList
            if ($rawMirrors) {
                foreach ($rm in @($rawMirrors)) {
                    if ($rm -and $rm.embedUrl) { [void]$mirrors.Add($rm) }
                }
            }
            if ($mirrors.Count -eq 0) {
                Log-Anime "  Skipping (no mirrors): $($parsedInfo.cleanTitle)"
                continue
            }

            if ($src.enrichAnimeGG -and $parsedInfo.epNum -gt 0 -and $mirrors.Count -lt 4) {
                $ggMirrors = Try-GetAnimeGgMirrors $parsedInfo.seriesSlug $parsedInfo.epNum
                if ($ggMirrors) {
                    foreach ($gm in @($ggMirrors)) {
                        if (-not $gm -or -not $gm.embedUrl) { continue }
                        [void]$mirrors.Add([PSCustomObject]@{
                            index     = ($mirrors.Count + 1)
                            label     = $gm.label
                            embedHtml = $gm.embedHtml
                            embedUrl  = $gm.embedUrl
                        })
                    }
                }
            }

            # Thumbnail + Description + Series Categories
            $thumb = ''
            if ($epHtml -match '<meta property="og:image" content="([^"]+)"') { $thumb = $Matches[1].Trim() }
            $desc = ''
            if ($epHtml -match '<meta property="og:description" content="([^"]+)"') {
                $desc = Normalize-PlainText $Matches[1]
            }

            $genres = @('Anime')
            if ($epHtml -match "href=`"($($src.seriesPattern))`"") {
                $sUrl = $Matches[1]
                if (-not $seriesMetaCache.ContainsKey($sUrl)) {
                    $sHtml = Fetch-PageHtml $sUrl
                    $sThumb = ''
                    $sGenres = New-Object System.Collections.ArrayList
                    [void]$sGenres.Add('Anime')
                    if ($sHtml) {
                        if ($sHtml -match '<meta property="og:image" content="([^"]+)"') { $sThumb = $Matches[1].Trim() }
                        elseif ($sHtml -match '(?s)<div class="thumb">.*?<img[^>]+(?:data-lazy-src|data-src|src)="([^"]+)"') { $sThumb = $Matches[1].Trim() }
                        if ($sHtml -match '(?s)<div class="genxed">(.*?)</div>') {
                            foreach ($gm in [regex]::Matches($Matches[1], '>([^<]+)</a>')) {
                                $gName = Normalize-PlainText $gm.Groups[1].Value
                                if ($gName -and $sGenres -notcontains $gName) { [void]$sGenres.Add($gName) }
                            }
                        }
                    }
                    $seriesMetaCache[$sUrl] = @{ thumb = $sThumb; genres = @($sGenres) }
                }
                $meta = $seriesMetaCache[$sUrl]
                if ((-not $thumb -or $thumb -match 'logo|icon') -and $meta.thumb) { $thumb = $meta.thumb }
                if ($meta.genres.Count -gt 0) { $genres = $meta.genres }
            }

            if (-not $thumb -or $thumb -match 'logo|icon') {
                if (-not $seriesMetaCache.ContainsKey("anilist:$($parsedInfo.seriesSlug)")) {
                    $alThumb = ''
                    try {
                        $body = @{
                            query     = 'query ($search: String) { Media(search: $search, type: ANIME) { coverImage { large } } }'
                            variables = @{ search = $parsedInfo.series }
                        } | ConvertTo-Json -Compress
                        $alResp = Invoke-RestMethod -Uri 'https://graphql.anilist.co' -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 8
                        if ($alResp.data.Media.coverImage.large) { $alThumb = [string]$alResp.data.Media.coverImage.large }
                    } catch {}
                    $seriesMetaCache["anilist:$($parsedInfo.seriesSlug)"] = $alThumb
                }
                if ($seriesMetaCache["anilist:$($parsedInfo.seriesSlug)"]) {
                    $thumb = $seriesMetaCache["anilist:$($parsedInfo.seriesSlug)"]
                }
            }

            $pubIso = if ($post.date_gmt) { ([datetime]$post.date_gmt).ToString('R') } elseif ($post.date) { ([datetime]$post.date).ToString('R') } else { (Get-Date).ToString('R') }

            # Update / merge series file
            $seriesObj = Load-SeriesFile $parsedInfo.seriesSlug $parsedInfo.series
            $localThumb = Save-LocalAnimeThumbnail $parsedInfo.seriesSlug @($seriesObj.thumbnail, $thumb) $parsedInfo.series
            if ($localThumb) {
                $seriesObj.thumbnail = $localThumb
                $thumb = $localThumb
            } elseif ($thumb -and (-not $seriesObj.thumbnail -or $thumb -match 'i\d+\.wp\.com')) {
                $seriesObj.thumbnail = $thumb
            }
            if ($genres.Count -gt $seriesObj.categories.Count) {
                $seriesObj.categories = $genres
            }
            if ($desc -and (-not $seriesObj.description -or $desc.Length -gt $seriesObj.description.Length)) {
                $seriesObj.description = $desc
            }
            $seriesObj.updatedAt = $pubIso

            # Merge into existing episode with same epNum if present from other source
            $existingEp = $null
            if ($parsedInfo.epNum -gt 0) {
                foreach ($epEntry in $seriesObj.episodes) {
                    if ([double]$epEntry.epNum -eq [double]$parsedInfo.epNum) {
                        $existingEp = $epEntry
                        break
                    }
                }
            }
            if (-not $existingEp) {
                foreach ($epEntry in $seriesObj.episodes) {
                    if ($epEntry.link -eq $postLink) { $existingEp = $epEntry; break }
                }
            }

            if ($existingEp) {
                # Merge unique mirrors cleanly
                $mergedUrls = @{}
                $mergedList = New-Object System.Collections.ArrayList
                foreach ($em in $existingEp.mirrors) {
                    if ($em.embedUrl -and -not $mergedUrls.ContainsKey($em.embedUrl)) {
                        $mergedUrls[$em.embedUrl] = $true
                        [void]$mergedList.Add($em)
                    }
                }
                foreach ($nm in $mirrors) {
                    if ($nm.embedUrl -and -not $mergedUrls.ContainsKey($nm.embedUrl)) {
                        $mergedUrls[$nm.embedUrl] = $true
                        [void]$mergedList.Add([PSCustomObject]@{
                            index     = ($mergedList.Count + 1)
                            label     = $nm.label
                            embedHtml = $nm.embedHtml
                            embedUrl  = $nm.embedUrl
                        })
                    }
                }
                $existingEp.mirrors = @($mergedList)
                if ($thumb -and -not $existingEp.thumbnail) { $existingEp.thumbnail = $thumb }
            } else {
                [void]$seriesObj.episodes.Add([PSCustomObject]@{
                    title     = $parsedInfo.cleanTitle
                    epNum     = $parsedInfo.epNum
                    link      = $postLink
                    pubDate   = $pubIso
                    thumbnail = $thumb
                    source    = $src.name
                    mirrors   = @($mirrors)
                })
            }

            # Re-sort series episodes in ascending order (1, 2, 3, 4...)
            $sortedEps = @($seriesObj.episodes | Sort-Object @{ Expression = { [double]$_.epNum }; Ascending = $true }, @{ Expression = { $_.pubDate }; Ascending = $true })
            $epArrayList = New-Object System.Collections.ArrayList
            foreach ($se in $sortedEps) { [void]$epArrayList.Add($se) }
            $seriesObj.episodes = $epArrayList
            $dirtySeries[$parsedInfo.seriesSlug] = $true

            # Add entry to anime/catalog.json if not duplicate series+ep or new link
            $existingLinks[$postLink] = $true
            $finalThumb = if ($thumb) { $thumb } else { $seriesObj.thumbnail }
            [void]$existingCatalog.Add([PSCustomObject]@{
                title       = $parsedInfo.cleanTitle
                series      = $parsedInfo.series
                seriesSlug  = $parsedInfo.seriesSlug
                epNum       = $parsedInfo.epNum
                link        = $postLink
                pubDate     = $pubIso
                categories  = $genres
                thumbnail   = $finalThumb
                source      = $src.name
                mirrorCount = $mirrors.Count
            })

            $scrapedForSource++
            $newCatalogCount++
            Log-Anime "  [$($src.name) #$scrapedForSource] $($parsedInfo.cleanTitle) ($($mirrors.Count) mirrors)"
        }
    }
}


# Optional: pull completed anime series / finished seasons from popular completed archive
if ($SyncCompleted -and $CompletedSeriesLimit -gt 0) {
    Log-Anime "Scanning completed anime archives (limit: $CompletedSeriesLimit series)..."
    $completedAddedSeries = 0
    $archivePages = @()
    for ($ap = 1; $ap -le 30; $ap++) {
        $archivePages += "https://animenosub.to/anime/?status=completed&order=popular&page=$ap"
        $archivePages += "https://anitaku.io/series/?status=completed&order=popular&page=$ap"
    }
    foreach ($archUrl in $archivePages) {
        if ($completedAddedSeries -ge $CompletedSeriesLimit) { break }
        $archHtml = Fetch-PageHtml $archUrl
        if (-not $archHtml) { continue }
        $sMatches = [regex]::Matches($archHtml, 'href="(https://(?:animenosub\.to/anime|anitaku\.io/series)/[^"/?]+/)"')
        $sUrls = @($sMatches | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -notmatch '/(anime|series|feed|list-mode)/$' } | Select-Object -Unique)

        foreach ($sPageUrl in $sUrls) {
            if ($completedAddedSeries -ge $CompletedSeriesLimit) { break }
            $rawSeg = ($sPageUrl.TrimEnd('/') -split '/')[-1]
            $slugGuess = Get-AnimeSeriesSlug $rawSeg
            if ($script:BLOCKED_SERIES_SLUGS.ContainsKey($slugGuess)) { continue }
            $sFile = Join-Path $seriesDir "$slugGuess.json"
            if (Test-Path $sFile) {
                try {
                    $chk = Get-Content -Raw $sFile -Encoding utf8 | ConvertFrom-Json
                    if (@($chk.episodes).Count -ge 6 -and $chk.status -eq 'Completed') { continue }
                } catch {}
            }

            $sHtml = Fetch-PageHtml $sPageUrl
            if (-not $sHtml) { continue }
            $epUrls = @([regex]::Matches($sHtml, 'href="(https://(?:animenosub\.to|anitaku\.io)/[^"]*episode-\d+[^"]*)"') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique | Select-Object -First $SeriesEpLimit)
            if ($epUrls.Count -eq 0) { continue }

            $sName = $rawSeg -replace '-', ' '
            if ($sHtml -match '<h1[^>]*class="[^"]*entry-title[^"]*"[^>]*>(.*?)</h1>') {
                $sName = Normalize-PlainText $Matches[1]
            }
            $sSlug = Get-AnimeSeriesSlug $sName
            $sObj = Load-SeriesFile $sSlug $sName
            if ($sObj.PSObject.Properties['status']) { $sObj.status = 'Completed' } else { $sObj | Add-Member -NotePropertyName status -NotePropertyValue 'Completed' -Force }

            if ($sHtml -match '<meta property="og:image" content="([^"]+)"' -and $Matches[1] -notmatch 'logo|icon') {
                $sObj.thumbnail = $Matches[1].Trim()
            } elseif ($sHtml -match '(?s)<div class="thumb">.*?<img[^>]+(?:data-lazy-src|data-src|src)="([^"]+)"' -and $Matches[1] -notmatch 'logo|icon') {
                $sObj.thumbnail = $Matches[1].Trim()
            }
            $localCompThumb = Save-LocalAnimeThumbnail $sSlug @($sObj.thumbnail) $sObj.series
            if ($localCompThumb) { $sObj.thumbnail = $localCompThumb }
            if ($sHtml -match '(?s)<div class="genxed">(.*?)</div>') {
                $gList = New-Object System.Collections.ArrayList
                [void]$gList.Add('Anime')
                foreach ($gm in [regex]::Matches($Matches[1], '>([^<]+)</a>')) {
                    $gn = Normalize-PlainText $gm.Groups[1].Value
                    if ($gn -and $gList -notcontains $gn) { [void]$gList.Add($gn) }
                }
                $sObj.categories = @($gList)
            }
            if ($sHtml -match '<meta property="og:description" content="([^"]+)"') {
                $sObj.description = Normalize-PlainText $Matches[1]
            }

            $srcName = if ($sPageUrl -like '*anitaku*') { 'anitaku' } else { 'animenosub' }
            $defLbl = if ($srcName -eq 'anitaku') { 'Anitaku HD (Sub)' } else { 'SUB - Server 1' }
            $addedForSeries = 0
            foreach ($epLink in $epUrls) {
                if ($existingLinks.ContainsKey($epLink)) { continue }
                $epHtml = Fetch-PageHtml $epLink
                if (-not $epHtml) { continue }
                $rawMirrors = Extract-WordPressMirrors $epHtml $defLbl
                $mList = New-Object System.Collections.ArrayList
                if ($rawMirrors) {
                    foreach ($rm in @($rawMirrors)) {
                        if ($rm -and $rm.embedUrl) { [void]$mList.Add($rm) }
                    }
                }
                if ($mList.Count -eq 0) { continue }

                $epTitle = "$sName Episode"
                if ($epHtml -match '<h1[^>]*class="[^"]*entry-title[^"]*"[^>]*>(.*?)</h1>') {
                    $epTitle = Normalize-PlainText $Matches[1]
                }
                $epInfo = Get-AnimeSeriesAndEp $epTitle $epLink
                $epThumb = $sObj.thumbnail
                if (-not $epThumb -and $epHtml -match '<meta property="og:image" content="([^"]+)"' -and $Matches[1] -notmatch 'logo|icon') {
                    $epThumb = $Matches[1].Trim()
                }
                $rawDateStr = ''
                if ($epHtml -match '<meta[^>]+property=["'']article:published_time["''][^>]+content=["'']([^"'']+)["'']') {
                    $rawDateStr = $Matches[1]
                } elseif ($epHtml -match '<meta[^>]+content=["'']([^"'']+)["''][^>]+property=["'']article:published_time["'']') {
                    $rawDateStr = $Matches[1]
                } elseif ($epHtml -match '"datePublished"\s*:\s*"([^"]+)"') {
                    $rawDateStr = $Matches[1]
                } elseif ($epHtml -match '<time[^>]+(?:entry-date|published)[^>]+datetime=["'']([^"'']+)["'']') {
                    $rawDateStr = $Matches[1]
                } elseif ($epHtml -match '<time[^>]+datetime=["'']([^"'']+)["'']') {
                    $rawDateStr = $Matches[1]
                }
                $pubDate = [DateTimeOffset]::UtcNow.UtcDateTime.ToString('r', [System.Globalization.CultureInfo]::InvariantCulture)
                if ($rawDateStr) {
                    try { $pubDate = ([DateTimeOffset]::Parse($rawDateStr)).UtcDateTime.ToString('r', [System.Globalization.CultureInfo]::InvariantCulture) } catch {}
                }

                $sObj.updatedAt = $pubDate
                [void]$sObj.episodes.Add([PSCustomObject]@{
                    title     = $epInfo.cleanTitle
                    epNum     = $epInfo.epNum
                    link      = $epLink
                    pubDate   = $pubDate
                    thumbnail = $epThumb
                    source    = $srcName
                    mirrors   = @($mList)
                })
                $existingLinks[$epLink] = $true
                [void]$existingCatalog.Add([PSCustomObject]@{
                    title       = $epInfo.cleanTitle
                    series      = $sObj.series
                    seriesSlug  = $sSlug
                    epNum       = $epInfo.epNum
                    link        = $epLink
                    pubDate     = $pubDate
                    categories  = $sObj.categories
                    thumbnail   = $(if ($epThumb) { $epThumb } else { $sObj.thumbnail })
                    source      = $srcName
                    status      = 'Completed'
                    mirrorCount = $mList.Count
                })
                $addedForSeries++
                $newCatalogCount++
            }

            if ($addedForSeries -gt 0) {
                $sortedEps = @($sObj.episodes | Sort-Object @{ Expression = { [double]$_.epNum }; Ascending = $true })
                $epArrayList = New-Object System.Collections.ArrayList
                foreach ($se in $sortedEps) { [void]$epArrayList.Add($se) }
                $sObj.episodes = $epArrayList
                $dirtySeries[$sSlug] = $true
                $completedAddedSeries++
                Log-Anime "  [COMPLETED #$completedAddedSeries] $($sObj.series) -> +$addedForSeries eps"
            }
        }
    }
}
$utf8NoBom = New-Object System.Text.UTF8Encoding $false

# Write updated series JSON files
foreach ($slugKey in $dirtySeries.Keys) {
    $sObj = $seriesCache[$slugKey]
    $sPath = Join-Path $seriesDir "$slugKey.json"
    $outObj = [PSCustomObject]@{
        series      = $sObj.series
        seriesSlug  = $sObj.seriesSlug
        thumbnail   = $sObj.thumbnail
        categories  = $sObj.categories
        description = $sObj.description
        status      = $(if ($sObj.status) { $sObj.status } else { 'Ongoing' })
        updatedAt   = $sObj.updatedAt
        episodes    = @($sObj.episodes)
    }
    [System.IO.File]::WriteAllText($sPath, ($outObj | ConvertTo-Json -Compress -Depth 8), $utf8NoBom)
}

# Deduplicate anime/catalog.json by (seriesSlug + epNum) keeping richer mirrorCount / newer entry, sorted newest-first
$byKey = @{}
foreach ($entry in $existingCatalog) {
    $k = if ($entry.seriesSlug -and ([double]$entry.epNum -gt 0)) { "$($entry.seriesSlug)_$($entry.epNum)" } else { $entry.link }
    if (-not $k) { continue }
    if ($byKey.ContainsKey($k)) {
        $prev = $byKey[$k]
        # Prefer entry with thumbnail + more mirrors
        if (($entry.thumbnail -and -not $prev.thumbnail) -or ([int]$entry.mirrorCount -gt [int]$prev.mirrorCount)) {
            $byKey[$k] = $entry
        }
    } else {
        $byKey[$k] = $entry
    }
}

# Refresh mirrorCount & thumbnail from series JSON where merged
foreach ($entry in $byKey.Values) {
    if ($entry.seriesSlug -and $seriesCache.ContainsKey($entry.seriesSlug)) {
        $sObj = $seriesCache[$entry.seriesSlug]
        if ($sObj.thumbnail -and ($sObj.thumbnail.StartsWith('anime/thumbnails/') -or -not $entry.thumbnail)) { $entry.thumbnail = $sObj.thumbnail }
        foreach ($ep in $sObj.episodes) {
            if ([double]$ep.epNum -eq [double]$entry.epNum -and $ep.epNum -gt 0) {
                $entry.mirrorCount = @($ep.mirrors).Count
                if (-not $entry.thumbnail -and $ep.thumbnail) { $entry.thumbnail = $ep.thumbnail }
                break
            }
        }
    }
}

$finalCatalog = @($byKey.Values | Sort-Object @{ Expression = { try { [datetime]$_.pubDate } catch { [datetime]::MinValue } }; Ascending = $false })
[System.IO.File]::WriteAllText($animeCatalogPath, ($finalCatalog | ConvertTo-Json -Compress -Depth 5), $utf8NoBom)
Log-Anime "Anime sync complete! Added $newCatalogCount posts | Series updated: $($dirtySeries.Count) | Catalog total: $($finalCatalog.Count)"
