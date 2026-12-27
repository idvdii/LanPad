param(
    [string]$Apk="$PSScriptRoot\build\LanPad.apk",
    [string]$Sdk=$env:ANDROID_HOME,
    [string]$Jdk=$env:JAVA_HOME,
    [string]$BuildTools="36.0.0",
    [string]$ExpectedSigner="",
    [switch]$Preview,
    [switch]$ReaderProbe,
    [int]$Code=0
)
$ErrorActionPreference='Stop'
if(!$Sdk){$Sdk="$env:LOCALAPPDATA\Android\Sdk"}
if(!$Jdk){throw 'Set JAVA_HOME to the JDK folder'}
$bt=Join-Path $Sdk "build-tools\$BuildTools"
$Apk=(Resolve-Path -LiteralPath $Apk).Path
$meta=& "$bt\aapt.exe" dump badging $Apk
if($LASTEXITCODE){throw 'Cannot parse APK'}
$summary=$meta -join [Environment]::NewLine
if($ReaderProbe -and !$Preview){throw 'ReaderProbe requires -Preview'}
$pkg=if($ReaderProbe){'cn.lanpad.mobile.preview.reader'}elseif($Preview){'cn.lanpad.mobile.preview'}else{'cn.lanpad.mobile'}
$manifest=[xml](Get-Content -LiteralPath "$PSScriptRoot/app/AndroidManifest.xml" -Raw)
$versionName=$manifest.manifest.versionName
$versionCode=if($Code -gt 0){$Code}else{$manifest.manifest.versionCode}
foreach($pattern in @("package: name='$pkg'","versionName='$versionName'","versionCode='$versionCode'","sdkVersion:'26'","targetSdkVersion:'37'","launchable-activity: name='cn.lanpad.mobile.MainActivity'")){
    if(!$summary.Contains($pattern)){throw "Unexpected manifest: $pattern"}
}
if($summary -match "application-debuggable|native-code:|split='"){throw 'Debug, ABI-specific or split package detected'}
$meta | Select-String -Pattern '^(package:|sdkVersion:|targetSdkVersion:|launchable-activity:)'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($Apk)
try{
    foreach($entry in 'AndroidManifest.xml','classes.dex','resources.arsc','assets/editor.html','assets/preview.html','assets/licenses.txt'){
        if($archive.GetEntry($entry).Length -lt 1){throw "Missing $entry"}
    }
    if($archive.Entries.FullName -match '^lib/|[.](so|p12|jks|dpapi|keystore)$'){throw 'Unexpected packaged files'}
    if(($archive.Entries.FullName | Group-Object | Where-Object Count -gt 1)){throw 'Duplicate files'}
}finally{$archive.Dispose()}
& "$bt\zipalign.exe" -c -P 16 4 $Apk
if($LASTEXITCODE){throw 'APK alignment failed'}
$report=& "$Jdk\bin\java.exe" '--enable-native-access=ALL-UNNAMED' -jar "$bt\lib\apksigner.jar" verify --verbose --print-certs $Apk
if($LASTEXITCODE){throw 'Signature verification failed'}
if(!($report -match 'v2 scheme.*true') -or !($report -match 'v3 scheme.*true')){throw 'Missing v2 or v3 signature'}
$cert=$report | Where-Object {$_ -match 'Signer #1 certificate SHA-256 digest:'}
if(!$cert){throw 'No signing certificate'}
if($ExpectedSigner -and ($cert.Split(':')[-1].Trim() -ne ($ExpectedSigner -replace '[: ]',''))){throw 'Signer mismatch'}
$report | Select-String 'certificate SHA-256 digest:|v[23] scheme|Number of signers'
Get-FileHash -LiteralPath $Apk -Algorithm SHA256 | Format-List
Write-Output 'PASS - signed, aligned, universal APK'
