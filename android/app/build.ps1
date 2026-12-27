param([string]$Sdk=$env:ANDROID_HOME,[string]$Jdk=$env:JAVA_HOME,[string]$BuildTools='36.0.0',[string]$Platform='android-37.0',[string]$Work="$PSScriptRoot\..\build",[int]$Code=0,[switch]$Preview,[switch]$ReaderProbe)
$ErrorActionPreference="Stop"
if($ReaderProbe -and !$Preview){throw "ReaderProbe requires a separate preview build"}
Push-Location -LiteralPath $PSScriptRoot
try{
if(!$Sdk){$Sdk="$env:LOCALAPPDATA\Android\Sdk"}
if(!$Jdk){throw 'Set JAVA_HOME to JDK 17+ or Android Studio JBR'}
$bt=Join-Path $Sdk "build-tools\$BuildTools"
$android=Join-Path $Sdk "platforms\$Platform\android.jar"
$libs=@(Get-ChildItem -LiteralPath lib -Filter '*.jar' | Sort-Object Name | ForEach-Object {$_.FullName})
$classpath=$libs -join ';'
$java="$Jdk\bin\java.exe"
function Confirm-ToolRun([string]$name){if($LASTEXITCODE -ne 0){throw "$name failed ($LASTEXITCODE)"}}
New-Item -ItemType Directory -Force -Path $Work | Out-Null
$Work=(Resolve-Path -LiteralPath $Work).Path
$b=Join-Path $Work ("apk-" + [Guid]::NewGuid().ToString('N'))
foreach($dir in 'classes','gen','dex'){New-Item -ItemType Directory -Force -Path "$b\$dir" | Out-Null}
$manifest="$PSScriptRoot\AndroidManifest.xml"
$linkArgs=@()
if($Code -gt 0 -or $Preview){
 $xml=[IO.File]::ReadAllText($manifest)
 if($Preview){
  $previewName='cn.lanpad.mobile.preview'
  $attributes='android:label="同桌试用"'
  if($ReaderProbe){
   $previewName+='.reader'
   $attributes='android:label="同桌阅读测试" android:name="cn.lanpad.mobile.ReaderProbe"'
  }
  $xml=$xml.Replace('android:label="同桌"',$attributes)
  $linkArgs=@('--rename-manifest-package',$previewName)
 }
 if($Code -gt 0){$xml=$xml -replace 'android:versionCode="[0-9]+"',('android:versionCode="'+$Code+'"')}
 $manifest="$b\AndroidManifest.xml"; [IO.File]::WriteAllText($manifest,$xml)
}
& "$bt\aapt2.exe" compile --dir res -o "$b\res.zip"
Confirm-ToolRun 'compile resources'
& "$bt\aapt2.exe" link -I $android --manifest $manifest @linkArgs --java "$b\gen" --auto-add-overlay -A assets -o "$b\base.apk" "$b\res.zip"
Confirm-ToolRun 'link resources'
$files=@(Get-ChildItem -Path src,"$b\gen" -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
if($ReaderProbe){$files+=(Resolve-Path -LiteralPath "$PSScriptRoot/../qa/ReaderProbe.java").Path}
& "$Jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -g:none -bootclasspath "$android;$bt\core-lambda-stubs.jar" -cp $classpath -d "$b\classes" $files
Confirm-ToolRun 'javac'
& "$Jdk\bin\jar.exe" --create --file "$b\app.jar" -C "$b\classes" .
Confirm-ToolRun 'jar'
& $java '-Xmx2000m' -cp "$bt\lib\d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $android --output "$b\dex" "$b\app.jar" $libs
Confirm-ToolRun 'd8'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::Open("$b\base.apk",[IO.Compression.ZipArchiveMode]::Update)
try{
 foreach($d in (Get-ChildItem "$b\dex\*.dex")){[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z,$d.FullName,$d.Name,[IO.Compression.CompressionLevel]::Optimal) | Out-Null}
 $o=[IO.Compression.ZipFile]::OpenRead("$PSScriptRoot\lib\okhttp.jar")
 try{
  foreach($e in $o.Entries){
   if($e.FullName -like 'okhttp3/internal/publicsuffix/*' -and $e.Length){
    $target=$z.CreateEntry($e.FullName); $src=$e.Open();$dst=$target.Open()
    try{$src.CopyTo($dst)}finally{$dst.Dispose();$src.Dispose()}
   }
  }
 }finally{$o.Dispose()}
}finally{$z.Dispose()}
& "$bt\zipalign.exe" -P 16 -f 4 "$b\base.apk" "$b\aligned.apk"
Confirm-ToolRun 'zipalign'
$baseName=if($ReaderProbe){'reader-aligned.apk'}elseif($Preview){'preview-aligned.apk'}else{'aligned.apk'}
Copy-Item -LiteralPath "$b\aligned.apk" -Destination (Join-Path $Work $baseName) -Force
"Unsigned aligned package: $Work\$baseName"
}finally{Pop-Location}
