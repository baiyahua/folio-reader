# Keep arguments literal, including Cargo's `-- --locked` separator. An advanced
# parameter binder interprets these tokens before pnpm can receive them.
$PnpmArgs = @($args)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoots = @()

# Discover the installed package rather than hard-coding a Codex version.
try {
    $runtimeRoots += Get-AppxPackage -Name '*CodexPrimaryRuntime*' -ErrorAction Stop |
        Sort-Object Version -Descending |
        ForEach-Object { $_.InstallLocation }
} catch {
    # Codex's restricted shell may not expose the package registry.
}

$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCommand) {
    $nodeBin = Split-Path -Parent $nodeCommand.Source
    $dependenciesRoot = Split-Path -Parent (Split-Path -Parent $nodeBin)
    $runtimeRoots += Split-Path -Parent $dependenciesRoot
}

$runtimeRoot = $runtimeRoots | Select-Object -Unique | Where-Object {
    (Test-Path -LiteralPath (Join-Path $_ 'dependencies\node\bin\node.exe')) -and
    (Test-Path -LiteralPath (Join-Path $_ 'dependencies\bin\fallback\pnpm.cmd'))
} | Select-Object -First 1

if (-not $runtimeRoot) {
    throw 'Codex bundled Node.js and pnpm were not found. Open/update Codex and retry.'
}

$nodeDirectory = Join-Path $runtimeRoot 'dependencies\node\bin'
$pnpmDirectory = Join-Path $runtimeRoot 'dependencies\bin\fallback'
$originalPath = $env:Path
$commandExitCode = 1
if (-not $PnpmArgs -or $PnpmArgs.Count -eq 0) {
    $PnpmArgs = @('tauri', 'dev')
}

try {
    # Child processes (Vite and Tauri hooks) also need these commands on PATH.
    $env:Path = "$nodeDirectory;$pnpmDirectory;$originalPath"
    Push-Location -LiteralPath $projectRoot
    try {
        Write-Host "Using Codex runtime: $runtimeRoot"
        & (Join-Path $pnpmDirectory 'pnpm.cmd') @PnpmArgs
        $commandExitCode = $LASTEXITCODE
    } finally {
        Pop-Location
    }
} finally {
    $env:Path = $originalPath
}

exit $commandExitCode
