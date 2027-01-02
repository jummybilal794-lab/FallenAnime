# sync-and-push.ps1
# Self-healing automated synchronization, sitemap generation, and GitHub push

$repoPath = "C:\Users\jummy\OneDrive\Documents\GitHub\FallenAnime"
Set-Location $repoPath

# Dynamically find GitHub Desktop's git directory and add it to the environment PATH
$gitFolder = Get-ChildItem -Path "C:\Users\jummy\AppData\Local\GitHubDesktop\app-*" | 
             Sort-Object Name -Descending | 
             Select-Object -First 1 | 
             ForEach-Object { Join-Path $_.FullName "resources\app\git\cmd" }

if ($gitFolder -and (Test-Path $gitFolder)) {
    $env:PATH = "$gitFolder;$env:PATH"
}

function Sync-CleanWithOrigin {
    # Recover cleanly if any previous rebase or merge was left incomplete
    & git rebase --abort 2>$null | Out-Null
    & git merge --abort 2>$null | Out-Null

    # Discard volatile log/sitemap modifications before pulling
    & git checkout -- sync.log sitemap.xml 2>$null | Out-Null
    & git fetch origin main
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "git fetch origin main failed; continuing with local state."
        return
    }

    & git pull --rebase --autostash origin main
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Rebase diverged or conflicted; recovering local branch cleanly to origin/main..."
        & git rebase --abort 2>$null | Out-Null
        & git reset --hard origin/main
    }
}

# 1. Align cleanly with origin/main first so we never diverge or push stale data
Write-Host "=========================================="
Write-Host "Checking for latest changes from GitHub..."
Sync-CleanWithOrigin

# 2. Run local synchronization
Write-Host "=========================================="
Write-Host "Starting video database sync from Animexin..."
& "$repoPath\sync-videos.ps1" -Limit 100

# 3. Check if actual content (catalog, episodes, or thumbnails) changed before generating sitemap/committing
$contentChanges = & git status --porcelain catalog.json episodes/ thumbnails/
if (-not $contentChanges) {
    Write-Host "No new episodes or thumbnails to commit. Keeping working tree clean."
    & git checkout -- sync.log 2>$null | Out-Null
    Write-Host "=========================================="
    exit 0
}

& "$repoPath\generate-sitemap.ps1"

# 4. Commit and push changes with conflict-safe retry
Write-Host "Committing and pushing to GitHub..."
try {
    & git add --no-all catalog.json sitemap.xml episodes/ thumbnails/ sync.log
    & git diff --cached --quiet
    if ($LASTEXITCODE -ne 0) {
        & git commit -m "System: Auto-synced latest Animexin episodes and updated sitemap"
        
        & git push origin main
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Push conflicted with remote updates; rebasing cleanly and retrying..."
            & git fetch origin main
            & git pull --rebase --autostash origin main
            if ($LASTEXITCODE -ne 0) {
                Write-Warning "Rebase conflicted on generated files; resetting to origin/main and re-syncing cleanly..."
                & git rebase --abort 2>$null | Out-Null
                & git reset --hard origin/main
                & "$repoPath\sync-videos.ps1" -Limit 100
                & "$repoPath\generate-sitemap.ps1"
                & git add --no-all catalog.json sitemap.xml episodes/ thumbnails/ sync.log
                & git diff --cached --quiet
                if ($LASTEXITCODE -ne 0) {
                    & git commit -m "System: Auto-synced latest Animexin episodes and updated sitemap"
                }
            }
            & git push origin main
        }
        
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Successfully pushed latest updates to live website!"
        } else {
            Write-Warning "Push finished with exit code $LASTEXITCODE"
        }
    } else {
        Write-Host "No new updates found to commit."
    }
} catch {
    Write-Warning "Notice during commit and push: $_"
}
Write-Host "=========================================="
