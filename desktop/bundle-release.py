"""Create portable desktop archives. No Windows symlinks or Mac binaries run here."""
import hashlib, json, os, pathlib, plistlib, shutil, stat, struct, sys, time, zipfile, posixpath
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source=Path(__file__).resolve().parent
dist=Path(sys.argv[1] if len(sys.argv)>1 else source/'../pack-desktop').resolve()
package=json.loads((source/'package.json').read_text(encoding='utf-8'))
tag=package['version']
short_version=tag.split('-')[0]
build=str(package['lanpadBuild'])
assert len(short_version.split('.'))==3 and all(n.isdecimal() for n in short_version.split('.'))
assert build.isdecimal() and int(build)>0
product='同桌'
electron=source/'node_modules'/'electron'
ev=json.loads((electron/'package.json').read_text(encoding='utf-8'))['version']
sums=json.loads((electron/'checksums.json').read_text(encoding='utf-8'))
windows=Path((dist/'current-win32-x64.txt').read_text(encoding='utf-8').strip()).resolve()
assert windows.is_relative_to(dist) and windows.name==product+'-win32-x64'
out=dist/('archives-'+str(int(time.time()*1000)))
out.mkdir()
sha=lambda data:hashlib.sha256(data).hexdigest()
asar=(windows/'resources/app.asar').read_bytes()
data_offset=8+struct.unpack_from('<I',asar,4)[0]
header_length=struct.unpack_from('<I',asar,12)[0]
header=asar[16:16+header_length]
contents=json.loads(header)['files']
assert set(contents)=={'shell.cjs','main.cjs','icon.png','package.json'}
for name,info in contents.items():
    offset=data_offset+int(info['offset'])
    data=asar[offset:offset+info['size']]
    assert sha(data)==info['integrity']['hash']
    assert data==(dist/'shell'/name).read_bytes()
    if name.endswith('.cjs'):
        assert data==(source/name).read_bytes(), 'Rebuild the Windows package first'
    if name=='package.json':
        assert json.loads(data)['version']==tag
mac_asar={'Resources/app.asar':{'algorithm':'SHA256','hash':sha(header)}}

def mac(arch):
    src=dist/f'electron-v{ev}-darwin-{arch}.zip'
    assert sha(src.read_bytes())==sums[src.name]
    archive=out/f'LanPad-{tag}-Mac-{arch}.zip'
    target=f'{product}.app/'
    prefix=target+'Contents/'
    resource=prefix+'Resources/'
    plist_name=prefix+'Info.plist'
    original='Electron.app/'
    def add(arc,name,data):
        info=ZipInfo(name,time.localtime()[:6])
        info.create_system=3
        info.external_attr=(stat.S_IFREG|0o644)<<16
        arc.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=5)
    with ZipFile(src) as base,ZipFile(archive,'x',compression=ZIP_DEFLATED,compresslevel=5) as arc:
        for entry in base.infolist():
            old=entry.filename
            if not old.startswith(original):
                if old in ('LICENSE','LICENSES.chromium.html'):
                    add(arc,resource+old,base.read(old))
                continue
            new=target+old[len(original):]
            assert '..' not in new.split('/')
            if new==resource+'default_app.asar':continue
            if new==plist_name:
                meta=plistlib.loads(base.read(old))
                meta.update(dict(CFBundleIdentifier='cn.lanpad.desktop',CFBundleDisplayName=product,CFBundleName=product,
                    CFBundleShortVersionString=short_version,CFBundleVersion=build,CFBundleIconFile='LanPad.icns',
                    ElectronAsarIntegrity=mac_asar,LSApplicationCategoryType='public.app-category.productivity',
                    NSLocalNetworkUsageDescription='在局域网中发现你选择的电脑和手机，共享文件与协作文档。',
                    NSBonjourServices=['_lanpad._tcp']))
                add(arc,new,plistlib.dumps(meta,sort_keys=False))
                continue
            item=ZipInfo(new,entry.date_time)
            item.create_system=entry.create_system
            item.external_attr=entry.external_attr
            item.compress_type=ZIP_DEFLATED
            with base.open(entry) as inp,arc.open(item,'w') as writer:
                shutil.copyfileobj(inp,writer,1024*1024)
        add(arc,resource+'LanPad.icns',(dist/'lanpad.icns').read_bytes())
        add(arc,resource+'app.asar',asar)
        add(arc,resource+'第三方许可.txt',(dist/'第三方许可.txt').read_bytes())
    with ZipFile(archive) as z:
        assert z.testzip() is None
        names=set(z.namelist())
        assert len(names)==len(z.infolist()) and resource+'default_app.asar' not in names
        assert z.read(resource+'app.asar')==asar
        meta=plistlib.loads(z.read(plist_name))
        assert meta['ElectronAsarIntegrity']==mac_asar
        assert meta['CFBundleShortVersionString']==short_version and meta['CFBundleVersion']==build
        exe=prefix+'MacOS/'+meta['CFBundleExecutable']
        assert stat.S_IMODE(z.getinfo(exe).external_attr>>16)&0o111
        magic,cpu=struct.unpack_from('<II',z.read(exe))
        assert magic==0xfeedfacf and cpu=={'arm64':0x100000c,'x64':0x1000007}[arch]
        links=0
        for info in z.infolist():
            assert info.filename.startswith(target)
            if stat.S_ISLNK(info.external_attr>>16):
                links+=1
                dest=posixpath.normpath(posixpath.join(posixpath.dirname(info.filename),z.read(info).decode()))
                assert dest.startswith(target)
                for _ in range(10):
                    parts=dest.split('/')
                    changed=False
                    for i in range(1,len(parts)+1):
                        sub='/'.join(parts[:i])
                        if sub in names and stat.S_ISLNK(z.getinfo(sub).external_attr>>16):
                            dest=posixpath.normpath(posixpath.join(posixpath.dirname(sub),z.read(sub).decode(),*parts[i:]))
                            changed=True
                            break
                    if not changed:break
                assert dest in names or dest+'/' in names, (dest,info.filename)
        assert links>=10
        print(archive.name,'integrity OK, Unix links',links,'macOS',meta.get('LSMinimumSystemVersion'),flush=True)

def win():
    archive=out/f'LanPad-{tag}-Windows-x64.zip'
    with ZipFile(archive,'x',compression=ZIP_DEFLATED,compresslevel=6) as z:
        for file in sorted(windows.rglob('*')):
            if file.is_file():
                assert file.resolve().is_relative_to(windows)
                z.write(file,product+'/'+file.relative_to(windows).as_posix())
    with ZipFile(archive) as z:
        assert z.testzip() is None
        exe=z.read(product+'/同桌.exe')
        pe=struct.unpack_from('<I',exe,60)[0]
        assert exe[pe:pe+4]==b'PE\0\0' and struct.unpack_from('<H',exe,pe+4)[0]==0x8664
        assert struct.unpack_from('<H',exe,pe+24+68)[0]==2
        assert z.read(product+'/resources/app.asar')==asar
        assert len(z.namelist())>50
        print(archive.name,'GUI x64 verified, files',len(z.namelist()),flush=True)
if __name__=='__main__':
    win()
    for target in ('arm64','x64'):mac(target)
    (dist/'current-archives.txt').write_text(str(out),encoding='utf-8')
    print(out,flush=True)
