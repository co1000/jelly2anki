param(
    [string]$PythonExecutable = "python"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root "backend"
$pythonVersion = (& $PythonExecutable -c "import sys; print(f'{sys.version_info.major}{sys.version_info.minor}')").Trim()
$venv = Join-Path $env:TEMP ("jelly2anki-alpha-build-venv-" + $pythonVersion)
$venvPython = Join-Path $venv "Scripts\python.exe"
$artifacts = Join-Path $root "artifacts"
$tempStage = Join-Path $env:TEMP ("jelly2anki-addon-" + [guid]::NewGuid().ToString("N"))
$freezeDist = Join-Path $env:TEMP ("jelly2anki-cxfreeze-" + [guid]::NewGuid().ToString("N"))

& (Join-Path $root 'prepare-runtimes.ps1')

if (-not (Test-Path $venvPython)) {
    & $PythonExecutable -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw "No se pudo crear el entorno Python." }
}

& $venvPython -m pip install -r (Join-Path $backend "requirements-build.lock.txt")
if ($LASTEXITCODE -ne 0) { throw "Falló la instalación de requisitos Python." }

Push-Location $backend
$previousPath = $env:PATH
try {
    $env:PATH = (Join-Path $backend 'runtime\node') + [IO.Path]::PathSeparator + $previousPath
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "Falló npm ci." }

    npm audit --omit=dev
    if ($LASTEXITCODE -ne 0) { throw "La auditoría de dependencias Node.js encontró problemas." }

    npm test
    if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas de la extensión." }

    & $venvPython -m compileall -q gui_launcher.py translator_service.py scraper_service.py
    if ($LASTEXITCODE -ne 0) { throw "Falló la comprobación de sintaxis Python." }

    & $venvPython -m unittest discover -s tests
    if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas Python." }

    $pythonBase = (& $PythonExecutable -c "import sys; print(sys.base_prefix)").Trim()
    $previousTclLibrary = $env:TCL_LIBRARY
    $previousTkLibrary = $env:TK_LIBRARY
    try {
        $env:TCL_LIBRARY = Join-Path $pythonBase "tcl\tcl8.6"
        $env:TK_LIBRARY = Join-Path $pythonBase "tcl\tk8.6"
        & $venvPython (Join-Path $backend "setup_cxfreeze.py") build_exe --build-exe $freezeDist
        if ($LASTEXITCODE -ne 0) { throw "Falló la compilación del Backend." }
    }
    finally {
        if ($null -eq $previousTclLibrary) { Remove-Item Env:TCL_LIBRARY -ErrorAction SilentlyContinue }
        else { $env:TCL_LIBRARY = $previousTclLibrary }
        if ($null -eq $previousTkLibrary) { Remove-Item Env:TK_LIBRARY -ErrorAction SilentlyContinue }
        else { $env:TK_LIBRARY = $previousTkLibrary }
    }
}
finally {
    $env:PATH = $previousPath
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $artifacts, $tempStage | Out-Null
foreach ($file in @('__init__.py', 'backend_installer.py', 'manifest.json', 'meta.json', 'icono_addon.png', 'icons')) {
    Copy-Item -LiteralPath (Join-Path $root "anki-addon\$file") -Destination $tempStage -Recurse -Force
}

$addonArchive = Join-Path $artifacts "jelly2anki.ankiaddon"
$extensionArchive = Join-Path $artifacts "jelly2anki-extension.zip"
$backendArchive = Join-Path $artifacts 'jelly2anki-backend-windows-x64.zip'
Compress-Archive -Path (Join-Path $freezeDist '*') -DestinationPath $backendArchive -Force
$backendHash = (Get-FileHash $backendArchive -Algorithm SHA256).Hash.ToLowerInvariant()
$spec = @{ version='2.2.1-alpha.5'; sha256=$backendHash; url='https://github.com/co1000/jelly2anki/releases/download/v2.2.1-alpha.4/jelly2anki-backend-windows-x64.zip' } | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $tempStage 'backend-release.json'), $spec, [Text.UTF8Encoding]::new($false))
Compress-Archive -Path (Join-Path $tempStage "*") -DestinationPath $addonArchive -Force
Compress-Archive -Path (Join-Path $root "extension\*") -DestinationPath $extensionArchive -Force

Write-Host "Addon: $addonArchive"
Write-Host "Backend: $backendArchive"
Write-Host "Extension: $extensionArchive"
