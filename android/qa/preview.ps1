# A side-by-side test application. Never uses the production keystore.
param([string]$Sdk=$env:ANDROID_HOME,[string]$Jdk=$env:JAVA_HOME,[string]$BuildTools='36.0.0',[switch]$ReaderProbe)
$ErrorActionPreference='Stop'
if(!$Sdk){$Sdk="$env:LOCALAPPDATA\Android\Sdk"}
if(!$Jdk){throw 'Set JAVA_HOME to a JDK first'}
$root=(Resolve-Path -LiteralPath "$PSScriptRoot/..").Path
$work=Join-Path $root 'build/preview'
if($ReaderProbe){$work=Join-Path $root 'build/reader-probe'}
$bt=Join-Path $Sdk "build-tools/$BuildTools"
$bin=Join-Path $Jdk 'bin'
$store=Join-Path $work 'preview.p12'
$apk=Join-Path $work 'LanPad-preview.apk'
$inputApk=Join-Path $work 'preview-aligned.apk'
if($ReaderProbe){
 $apk=Join-Path $work 'LanPad-reader-probe.apk'
 $inputApk=Join-Path $work 'reader-aligned.apk'
}
& "$root/app/build.ps1" -Preview -ReaderProbe:$ReaderProbe -Work $work -Sdk $Sdk -Jdk $Jdk -BuildTools $BuildTools
# This deliberately public development password belongs only to the local
# temporary QA identity. The preview app uses a distinct package identifier.
if(!(Test-Path -LiteralPath $store)){
 & "$bin/keytool.exe" -genkeypair -alias preview -keystore $store -storetype PKCS12 -storepass android -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 1000 -dname 'CN=LanPad Preview Test Only' -noprompt
 if($LASTEXITCODE){throw 'Preview key generation failed'}
}
& "$bin/java.exe" '--enable-native-access=ALL-UNNAMED' -jar "$bt/lib/apksigner.jar" sign --ks $store --ks-key-alias preview --ks-pass pass:android --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out $apk $inputApk
if($LASTEXITCODE){throw 'Failed to sign preview'}
& "$root/verify.ps1" -Apk $apk -Preview -ReaderProbe:$ReaderProbe -Sdk $Sdk -Jdk $Jdk -BuildTools $BuildTools
