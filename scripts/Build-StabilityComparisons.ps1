$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path .).Path
$final = Join-Path $root 'dist'
if (-not (Test-Path -LiteralPath (Join-Path $final 'index.html'))) { throw 'Build the current app before preparing comparisons.' }
foreach ($version in @(@('s13','75f932c'), @('s14','9c1930a'), @('s14r','1436c7a'))) {
  $label, $commit = $version
  $temp = New-TemporaryFile
  $snapshot = Join-Path (Split-Path $temp.FullName) ('vfr-comparison-' + [Guid]::NewGuid())
  [void](New-Item -ItemType Directory -Path $snapshot)
  $moduleLink = Join-Path $snapshot 'node_modules'
  try {
    git archive --format=zip "--output=$($temp.FullName)" $commit
    if ($LASTEXITCODE) { throw 'git archive failed' }
    [IO.Compression.ZipFile]::ExtractToDirectory($temp.FullName, $snapshot)
    [void](New-Item -ItemType Junction -Path $moduleLink -Target (Join-Path $root 'node_modules'))
    node --env-file=.env.local node_modules/vite/bin/vite.js build $snapshot
    if ($LASTEXITCODE) { throw 'Vite build failed' }
    $assets = Join-Path $snapshot 'dist/assets'
    Get-ChildItem -LiteralPath $assets -File | ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $final 'assets')
    }
    Copy-Item -LiteralPath (Join-Path $snapshot 'dist/index.html') -Destination (Join-Path $final "qa-$label.html")
  } finally {
    if (Test-Path -LiteralPath $moduleLink) {
      if ((Get-Item -LiteralPath $moduleLink).LinkType -ne 'Junction') { throw 'Unexpected dependency path' }
      [IO.Directory]::Delete($moduleLink)
    }
    $actual = (Resolve-Path -LiteralPath $snapshot).Path
    if ((Split-Path $actual) -ne (Split-Path $temp.FullName) -or (Split-Path $actual -Leaf) -notmatch '^vfr-comparison-[0-9a-f-]{36}$') { throw 'Unexpected temporary checkout' }
    Remove-Item -LiteralPath $actual -Recurse -Force
    Remove-Item -LiteralPath $temp.FullName -Force
  }
}
