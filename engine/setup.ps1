# Prepares engine/bin: a luajit.exe host that runs on PoB's own (patched) lua51.dll.
# Re-run after updating the PathOfBuilding-PoE2 submodule.
$ErrorActionPreference = 'Stop'
$engine = $PSScriptRoot
$pob = Join-Path $engine 'PathOfBuilding-PoE2'
$bin = Join-Path $engine 'bin'

if (-not (Test-Path (Join-Path $pob 'src\HeadlessWrapper.lua'))) {
    git -C (Split-Path $engine) submodule update --init --depth 1
}

$lj = Get-Command luajit -ErrorAction SilentlyContinue
$ljPath = if ($lj) { $lj.Source } else { "$env:LOCALAPPDATA\Programs\LuaJIT\bin\luajit.exe" }
if (-not (Test-Path $ljPath)) {
    winget install --id DEVCOM.LuaJIT -e --silent --accept-source-agreements --accept-package-agreements
}
if (-not (Test-Path $ljPath)) { throw "luajit.exe not found at $ljPath" }

New-Item -ItemType Directory -Force $bin | Out-Null
Copy-Item $ljPath (Join-Path $bin 'luajit.exe') -Force
Copy-Item (Join-Path $pob 'runtime\lua51.dll') (Join-Path $bin 'lua51.dll') -Force

# luajit.exe imports a version-check symbol (luaJIT_version_2_1_<timestamp>) that must
# match the DLL's export. The function is a no-op marker, so retarget the import name.
$enc = [Text.Encoding]::GetEncoding(28591)  # latin1: 1 byte <-> 1 char
$rx = 'luaJIT_version_2_1_\d+'
$dllSym = [regex]::Match($enc.GetString([IO.File]::ReadAllBytes((Join-Path $bin 'lua51.dll'))), $rx).Value
$exeFile = Join-Path $bin 'luajit.exe'
$exeText = $enc.GetString([IO.File]::ReadAllBytes($exeFile))
$exeSym = [regex]::Match($exeText, $rx).Value
if (-not $dllSym -or -not $exeSym) { throw 'version symbol not found' }
if ($dllSym -ne $exeSym) {
    if ($dllSym.Length -ne $exeSym.Length) { throw "symbol length differs: $exeSym vs $dllSym" }
    [IO.File]::WriteAllBytes($exeFile, $enc.GetBytes($exeText.Replace($exeSym, $dllSym)))
    Write-Host "patched $exeSym -> $dllSym"
}
Write-Host "engine ready: $bin"
