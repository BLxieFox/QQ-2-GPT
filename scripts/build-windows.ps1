param([string]$Work = (Join-Path $env:TEMP ("qqbuild-" + [guid]::NewGuid().ToString("N").Substring(0,8))))
$ErrorActionPreference = 'Stop'
function Assert-CommandSuccess { if ($LASTEXITCODE -ne 0) { throw "Build command failed: $LASTEXITCODE" } }
if ($Work -match '[^\x00-\x7F]') { throw 'Use -Work with a new absolute ASCII path for Flutter and MSBuild.' }
$root = Split-Path $PSScriptRoot
Set-Location $root
$Work = (New-Item -ItemType Directory -Path $Work).FullName
Write-Host "Staging: $Work"
$ui = Join-Path $Work 'desktop'
New-Item -ItemType Directory $ui | Out-Null
Copy-Item desktop/lib,desktop/test,desktop/pubspec.yaml,desktop/pubspec.lock,desktop/analysis_options.yaml,desktop/.metadata -Destination $ui -Recurse
robocopy desktop/windows "$ui/windows" /E /XD ephemeral /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) {throw 'Could not stage Windows runner'}
Set-Location $ui
flutter.bat pub get --offline
if ($LASTEXITCODE -ne 0) {flutter.bat pub get; Assert-CommandSuccess}
dart.bat analyze lib test
Assert-CommandSuccess
flutter.bat test --no-pub
Assert-CommandSuccess
flutter.bat build windows --release --no-pub
Assert-CommandSuccess
Set-Location $root
npm.cmd test
Assert-CommandSuccess
$bundle = "$Work\bundle"
$runtime = "$bundle\runtime"
Copy-Item "$ui\build\windows\x64\runner\Release" $bundle -Recurse
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$crt = Get-ChildItem "$vs\VC\Redist\MSVC\14.*\x64\Microsoft.VC*.CRT" -Directory | Sort-Object FullName -Descending | Select-Object -First 1
if (!$crt) {throw 'Visual C++ redistributable missing'}
Copy-Item "$($crt.FullName)\*.dll" $bundle
New-Item -ItemType Directory "$runtime\scripts","$runtime\examples","$runtime\dist" | Out-Null
Copy-Item package.json,package-lock.json,LICENSE,.env.example $runtime
Copy-Item scripts/install-catalog.mjs,scripts/local.mjs,scripts/desktop.mjs,scripts/mcp-desktop.mjs,scripts/agent-call.mjs "$runtime\scripts"

Copy-Item examples/ai-bridge.mjs "$runtime\examples"
foreach ($file in (Get-ChildItem src -Recurse -Filter *.ts)) {
    $relative = $file.FullName.Substring($root.Length + 5) -replace '\.ts$','.js'
    if ($relative.StartsWith('test\') -or $relative.EndsWith('.d.js')) {continue}
    $dest = "$runtime\dist\$relative"
    New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
    Copy-Item "dist\$relative" $dest
}
Copy-Item (Get-Command node.exe).Source "$runtime\node.exe"
$version = node.exe -v
curl.exe -fsSL --retry 2 "https://raw.githubusercontent.com/nodejs/node/$version/LICENSE" -o "$runtime\LICENSE-node.txt"
Assert-CommandSuccess
Set-Location $runtime
npm.cmd ci --omit=dev --ignore-scripts --prefer-offline --no-audit --no-fund
Assert-CommandSuccess
# Only ship the independent bridge. The optional catalog is acquired by its end user.
$optional = Join-Path $runtime 'node_modules\@snowluma'
if ((Resolve-Path $optional).Path -ne "$Work\bundle\runtime\node_modules\@snowluma") {throw 'Invalid staging path'}
Move-Item -LiteralPath $optional -Destination "$Work\excluded-catalog"
Set-Location $root
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($bundle, "$Work\bundle.zip")
$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /optimize+ /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll /win32icon:desktop\windows\runner\resources\app_icon.ico "/resource:$Work\bundle.zip,bundle" "/out:$Work\QQ-2-GPT.exe" desktop\Bootstrap.cs
Assert-CommandSuccess
$env:QQ2GPT_REPORT="$Work\smoke.txt"
$proc = Start-Process -FilePath "$Work\QQ-2-GPT.exe" -ArgumentList '--smoke-test' -PassThru -WindowStyle Hidden
if (!$proc.WaitForExit(90000) -or $proc.ExitCode -ne 0) {throw 'Smoke test failed to run'}
$result = Get-Content $env:QQ2GPT_REPORT
Write-Host $result
if ($result -notlike 'PASS *') {throw 'Smoke test failed'}
New-Item -ItemType Directory -Force desktop/build | Out-Null
Copy-Item "$Work\QQ-2-GPT.exe" desktop/build/QQ-2-GPT.exe
Get-FileHash desktop/build/QQ-2-GPT.exe
