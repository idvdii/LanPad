param([string]$Jdk=$env:JAVA_HOME,[switch]$Benchmark,[switch]$PhoneShare,[string]$Sdk=$env:ANDROID_HOME,[string]$Platform='android-37.0',[string]$BuildTools='36.0.0')
$ErrorActionPreference='Stop'
if(!$Jdk){throw 'Set JAVA_HOME to a JDK or Android Studio JBR before running this script.'}
$src=Join-Path $PSScriptRoot '../app/src/cn/lanpad/mobile'
$classes=Join-Path $PSScriptRoot '../build/qa/jvm'
New-Item -ItemType Directory -Path $classes -Force | Out-Null
$files=@("$src/FileInfo.java","$src/DirectoryIndex.java","$src/TransferState.java","$src/SyncWindow.java","$src/ByteRange.java","$src/TextPages.java","$src/NearbyWire.java","$PSScriptRoot/NearbyWireChecks.java","$PSScriptRoot/NativeChecks.java")
$files+=@("$src/RemoteWire.java","$PSScriptRoot/RemoteWireChecks.java")
& "$Jdk/bin/javac.exe" --release 8 -Xlint:-options -encoding UTF-8 -d $classes $files
if($LASTEXITCODE){throw 'JVM checks did not compile.'}
$options=@()
if($Benchmark){$options+='--benchmark'}
& "$Jdk/bin/java.exe" -Xmx256m -cp $classes cn.lanpad.mobile.NativeChecks $options
if($LASTEXITCODE){throw 'JVM checks failed.'}

& "$Jdk/bin/java.exe" -Xmx128m -cp $classes cn.lanpad.mobile.NearbyWireChecks
if($LASTEXITCODE){throw 'Nearby protocol checks failed.'}
& "$Jdk/bin/java.exe" -Xmx128m -cp $classes cn.lanpad.mobile.RemoteWireChecks
if($LASTEXITCODE){throw 'Home invitation checks failed.'}
if($PhoneShare){
    if(!$Sdk){$Sdk="$env:LOCALAPPDATA/Android/Sdk"}
    $app=(Resolve-Path "$PSScriptRoot/../app").Path
    $android="$Sdk/platforms/$Platform/android.jar"
    $tools="$Sdk/build-tools/$BuildTools"
    $out=Join-Path $PSScriptRoot '../build/qa/phone'
    $gen=Join-Path $out 'generated'
    New-Item -ItemType Directory -Path $gen -Force | Out-Null
    # Generate R from the current tree. Never rely on a previous APK build.
    & "$tools/aapt2.exe" compile --dir "$app/res" -o "$out/res.zip"
    if($LASTEXITCODE){throw 'Resource compile failed.'}
    & "$tools/aapt2.exe" link -I $android --manifest "$app/AndroidManifest.xml" --java $gen -o "$out/checks.apk" "$out/res.zip"
    if($LASTEXITCODE){throw 'Resource link failed.'}
    $sources=@(Get-ChildItem -Path "$app/src",$gen -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
    & "$Jdk/bin/javac.exe" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$android;$tools/core-lambda-stubs.jar" -cp "$app/lib/*" -d $out $sources "$PSScriptRoot/PhoneShareChecks.java"
    if($LASTEXITCODE){throw 'Phone sharing checks did not compile.'}
    & "$Jdk/bin/java.exe" -Xmx256m -cp "$out;$android;$app/lib/*" cn.lanpad.mobile.PhoneShareChecks
    if($LASTEXITCODE){throw 'Phone sharing checks failed.'}
}
