param([string]$Binary = 'target/release/folio-reader.exe')
$ErrorActionPreference = 'Stop'
$folioProject = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $folioProject
try {
    & node scripts/check-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Release checks failed' }
    $folioVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $folioBinary = [IO.Path]::GetFullPath((Join-Path $folioProject $Binary))
    if (-not (Test-Path -LiteralPath $folioBinary -PathType Leaf)) { throw 'Build the Windows release executable first' }
    $folioRelease = Join-Path $folioProject 'release'
    New-Item -ItemType Directory -Path $folioRelease -Force | Out-Null
    $folioStage = Join-Path $folioRelease ('.stage-' + [guid]::NewGuid().ToString('N'))
    $folioApp = Join-Path $folioStage 'Folio'
    $folioSource = Join-Path $folioStage "Folio-v$folioVersion-source"
    New-Item -ItemType Directory -Path $folioApp,$folioSource -Force | Out-Null
    Copy-Item -LiteralPath $folioBinary -Destination (Join-Path $folioApp 'Folio.exe')
    Copy-Item -LiteralPath 'LICENSE' -Destination $folioApp
    Copy-Item -LiteralPath 'RELEASE_NOTES.md' -Destination (Join-Path $folioApp 'README.txt')
    & cargo metadata --locked --offline --filter-platform x86_64-pc-windows-msvc --format-version 1 | Set-Content -LiteralPath 'target/release-metadata.json' -Encoding utf8
    if ($LASTEXITCODE -ne 0) { throw 'Dependency metadata failed' }
    & node scripts/collect-release-licenses.mjs $folioApp
    if ($LASTEXITCODE -ne 0) { throw 'License collection failed' }
    # Explicit source allowlist derived from Git ignore rules, not the workspace tree.
    $folioSourceFiles = & git -c core.quotepath=false ls-files --cached --others --exclude-standard
    if ($LASTEXITCODE -ne 0) { throw 'Cannot enumerate repository source' }
    foreach ($folioFile in $folioSourceFiles) {
        if (-not (Test-Path -LiteralPath $folioFile -PathType Leaf)) { continue }
        $folioDest = [IO.Path]::GetFullPath((Join-Path $folioSource $folioFile))
        if (-not $folioDest.StartsWith($folioSource + [IO.Path]::DirectorySeparatorChar)) { throw 'Invalid source path' }
        New-Item -ItemType Directory -Path (Split-Path -Parent $folioDest) -Force | Out-Null
        Copy-Item -LiteralPath $folioFile -Destination $folioDest
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -AssemblyName System.IO.Compression
    $folioZips = @((Join-Path $folioRelease "Folio-v$folioVersion-windows-x64.zip"), (Join-Path $folioRelease "Folio-v$folioVersion-source.zip"))
    foreach ($folioZip in $folioZips) { if (Test-Path -LiteralPath $folioZip) { Remove-Item -LiteralPath $folioZip } }
    function Write-FolioZip([string]$folioFolder, [string]$folioZipPath) {
        $folioZipStream = [IO.File]::Create($folioZipPath)
        $folioArchive = [IO.Compression.ZipArchive]::new($folioZipStream, [IO.Compression.ZipArchiveMode]::Create, $false)
        try {
            $folioParent = Split-Path -Parent $folioFolder
            foreach ($folioEntry in Get-ChildItem -LiteralPath $folioFolder -File -Recurse -Force) {
                # .NET Framework's CreateFromDirectory can emit backslashes;
                # ZIP entries must use '/' so the source also extracts on Linux.
                $folioEntryName = $folioEntry.FullName.Substring($folioParent.Length + 1).Replace('\', '/')
                $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($folioArchive, $folioEntry.FullName, $folioEntryName, [IO.Compression.CompressionLevel]::Optimal)
            }
        } finally { $folioArchive.Dispose(); $folioZipStream.Dispose() }
    }
    Write-FolioZip $folioApp $folioZips[0]
    Write-FolioZip $folioSource $folioZips[1]
    $folioSums = foreach ($folioZip in $folioZips) {
        $folioStream = [IO.File]::OpenRead($folioZip)
        $folioHasher = [Security.Cryptography.SHA256]::Create()
        try { $folioDigest = [BitConverter]::ToString($folioHasher.ComputeHash($folioStream)).Replace('-', '').ToLowerInvariant() }
        finally { $folioStream.Dispose(); $folioHasher.Dispose() }
        $folioDigest + '  ' + [IO.Path]::GetFileName($folioZip)
    }
    $folioSums | Set-Content -LiteralPath (Join-Path $folioRelease 'SHA256SUMS.txt') -Encoding ascii
    Copy-Item -LiteralPath 'RELEASE_NOTES.md' -Destination (Join-Path $folioRelease 'RELEASE_NOTES.md') -Force
    # Remove only the exact temporary tree created by this invocation, inside release.
    $folioResolvedStage = [IO.Path]::GetFullPath($folioStage)
    if (-not $folioResolvedStage.StartsWith($folioRelease + [IO.Path]::DirectorySeparatorChar + '.stage-')) { throw 'Invalid staging cleanup path' }
    Remove-Item -LiteralPath $folioResolvedStage -Recurse -Force
    $folioZips | ForEach-Object { Get-Item -LiteralPath $_ | Select-Object Name,Length }
} finally { Pop-Location }
