param([string]$Out='build\LanPad.apk',[string]$Sdk=$env:ANDROID_HOME,[string]$Jdk=$env:JAVA_HOME,[string]$BuildTools='36.0.0')
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if(!$Sdk){$Sdk="$env:LOCALAPPDATA\Android\Sdk"}
if(!$Jdk){throw 'Set JAVA_HOME to Android Studio JBR or JDK'}
$bt=Join-Path $Sdk "build-tools\$BuildTools"
$bin=Join-Path $Jdk 'bin'
if(!(Test-Path -LiteralPath "$bin\keytool.exe") -or !(Test-Path -LiteralPath "$bt\lib\apksigner.jar")){throw 'Missing JDK or Android Build Tools'}
if(!(Test-Path -LiteralPath 'build\aligned.apk')){throw 'Run the build script first'}
New-Item -ItemType Directory -Force -Path private | Out-Null
$ks="private\lanpad-release.p12"
$lock="private\sign.dpapi"
if(!(Test-Path -LiteralPath $ks)){
 if(Test-Path -LiteralPath $lock){throw "Missing keystore"}
 $raw=New-Object byte[] 36
 [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($raw)
 $pw=[Convert]::ToBase64String($raw)
 $safe=ConvertTo-SecureString -String $pw -AsPlainText -Force
 $safe | ConvertFrom-SecureString | Set-Content -LiteralPath $lock -Encoding ascii
 $env:LP_KEYPASS=$pw
 & "$bin\keytool.exe" -genkeypair -alias lanpad -keystore $ks -storetype PKCS12 -storepass:env LP_KEYPASS -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 12000 -dname 'CN=LanPad Mobile, OU=Android, O=LanPad' -noprompt
 if($LASTEXITCODE -ne 0){$env:LP_KEYPASS=$null;throw 'key generation'}
}else{
 $safe=Get-Content -Raw -LiteralPath $lock
 $secret=ConvertTo-SecureString -String $safe.Trim()
 $env:LP_KEYPASS=([Net.NetworkCredential]::new('app',$secret)).Password
}
try{
 & "$bin\java.exe" '--enable-native-access=ALL-UNNAMED' -jar "$bt\lib\apksigner.jar" sign --ks $ks --ks-key-alias lanpad --ks-pass env:LP_KEYPASS --key-pass env:LP_KEYPASS --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out $Out build\aligned.apk
 if($LASTEXITCODE -ne 0){throw 'APK signing'}
}finally{ $env:LP_KEYPASS=$null }
& "$bin\java.exe" '--enable-native-access=ALL-UNNAMED' -jar "$bt\lib\apksigner.jar" verify --verbose --print-certs $Out
if($LASTEXITCODE -ne 0){throw 'APK verification'}
& "$bt\zipalign.exe" -c -P 16 4 $Out
if($LASTEXITCODE -ne 0){throw 'Alignment check'}
Get-FileHash -LiteralPath $Out | Format-List Hash
