param([string]$Destination = (Join-Path $PSScriptRoot 'backend\runtime'))

$ErrorActionPreference = 'Stop'
$cache = Join-Path $env:LOCALAPPDATA 'Jelly2Anki\build-cache'
New-Item -ItemType Directory -Force $cache, $Destination | Out-Null

function Get-VerifiedArchive($url, $hash) {
    $file = Join-Path $cache ([IO.Path]::GetFileName($url))
    if (-not (Test-Path $file) -or (Get-FileHash $file -Algorithm SHA256).Hash -ne $hash) {
        if ($url -like '*FFmpeg-Builds*') {
            Invoke-WebRequest 'https://api.github.com/repos/FFmpeg-Builds/FFmpeg-Builds/releases/assets/921582496' -Headers @{ Accept='application/octet-stream'; 'User-Agent'='Jelly2Anki-build' } -OutFile $file
        } else {
            Invoke-WebRequest $url -OutFile $file
        }
    }
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $hash) { throw "SHA256 incorrecto: $file" }
    return $file
}

$node = Get-VerifiedArchive 'https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x64.zip' '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
$ffmpeg = Get-VerifiedArchive 'https://github.com/FFmpeg/FFmpeg-Builds/releases/download/autobuild-2026-12-22-12-44/ffmpeg-n8.1.4-43-gfc652537fd-win64-lgpl-8.1.zip' 'e4abfdfd628137c9ac3fd34b828883e781ad25483ede5aa63139de30a0d9b9a4'
$ffmpegSource = Get-VerifiedArchive 'https://codeload.github.com/FFmpeg/FFmpeg/zip/fc652537fd46691a7f29c9dcd2de4aaca45cec6f' 'b5b961edffa98822178ee749fc3d5819e7cf686ec12d24ca8fe2ab509a5b0d3d'
$stage = Join-Path $cache ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $stage | Out-Null
try {
    Expand-Archive $node (Join-Path $stage 'node')
    Expand-Archive $ffmpeg (Join-Path $stage 'ffmpeg')
    $nodeRoot = Get-ChildItem (Join-Path $stage 'node') -Directory | Select-Object -First 1
    $ffRoot = Get-ChildItem (Join-Path $stage 'ffmpeg') -Directory | Select-Object -First 1
    $nodeDest = Join-Path $Destination 'node'
    $ffDest = Join-Path $Destination 'ffmpeg'
    New-Item -ItemType Directory -Force $nodeDest, $ffDest | Out-Null
    Copy-Item (Join-Path $nodeRoot.FullName 'node.exe'), (Join-Path $nodeRoot.FullName 'LICENSE') $nodeDest -Force
    foreach ($tool in @('ffmpeg.exe','ffprobe.exe')) {
        Copy-Item (Join-Path $ffRoot.FullName "bin\$tool") $ffDest -Force
    }
    if (Test-Path (Join-Path $ffRoot.FullName 'licenses')) {
        Copy-Item (Join-Path $ffRoot.FullName 'licenses') $ffDest -Recurse -Force
    }
    Copy-Item (Join-Path $PSScriptRoot 'runtime-notices.txt') $Destination -Force
    Copy-Item $ffmpegSource (Join-Path $ffDest 'ffmpeg-source.zip') -Force
} finally {
    $resolved = (Resolve-Path $stage).Path
    if ($resolved.StartsWith((Resolve-Path $cache).Path + [IO.Path]::DirectorySeparatorChar)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
