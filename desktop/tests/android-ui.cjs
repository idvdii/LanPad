'use strict'
// Optional end-to-end check for a dedicated, unlocked AVD. Does not install,
// reset, stop or enable any permissions on a device. Only the preview ID is used.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const {fixture,call,until}=require('./server-harness.cjs')
const Y=require('yjs')
const {checkPreview,app,native,device,input,snapshot,waitFor,text,tap,press}=require('./android-device.cjs')
async function nativeReader(){
  async function readPage(marker){
    return waitFor(nodes=>nodes.some(n=>n.text.includes('简版预览'))&&
      nodes.some(n=>n.text.includes(marker)),marker)
  }
  await readPage('PreviewOK')
  await press('关闭预览')
  for(const [file,first,second] of [
    ['长文本.txt','PageOne','PageTwo'],
    ['工作周报.docx','Hello LanPad.'],
    ['演示文稿.pptx','里程碑 1','里程碑 2'],
    ['项目进度.xlsx','负责人','同步验证']
  ]){
    await press(file)
    await readPage(first)
    if(second){
      await press('下一页')
      await readPage(second)
      await press('上一页')
      await readPage(first)
    }
    await press('关闭预览')
    console.log('PASS native Android reader',file)
  }
}
async function run(){
  checkPreview()
  const scope=fixture()
  try{
    const name='LanPad-QA.md'
    fs.writeFileSync(path.join(scope.share,name),'# ReaderTest\n\n**PreviewOK**\n\n|Key|Value|\n|---|---|\n|A|1|\n')
    if(native){
      fs.writeFileSync(path.join(scope.share,'长文本.txt'),'PageOne\n'+'一二三四五\r\n'.repeat(4571)+'PageTwo')
      for(const file of ['工作周报.docx','演示文稿.pptx','项目进度.xlsx']){
        fs.copyFileSync(path.join(__dirname,'samples',file),path.join(scope.share,file))
      }
    }
    const h=await scope.start(scope.share,[],true)
    assert.match(h.info.urls[0],/^10\.0\.2\.2:176\d\d$/)
    const security=async query=>{
      const result=await call(h.local,'/security',query,{post:!!query})
      assert.equal(result.status,200)
      return result.json
    }
    const rights=level=>JSON.stringify({[h.info.folders[0].id]:level})
    device('shell','am','start','-W','-n',app+'/cn.lanpad.mobile.MainActivity')
    await press('手动连接')
    const fields=await waitFor(nodes=>{
      const boxes=nodes.filter(n=>n.class==='android.widget.EditText')
      return boxes.length===2?boxes:null
    },'manual connection fields')
    tap(fields[0])
    await delay(400)
    input('text',h.info.urls[0])
    input('keyevent',61)
    await delay(300)
    // Type the ephemeral code only while our own password field is focused.
    await waitFor(nodes=>nodes.some(n=>n.class==='android.widget.EditText'&&n.focused==='true'&&n.password==='true'),'password field')
    input('text',h.pin)
    input('keyevent',66)
    const q=await until(async()=>(await security()).pending[0],15000)
    await security({op:'approve',id:q.id,rights:rights('r'),docs:0})
    await text('只读')
    await text(name)
    await press('上一级')
    await text('共享手机文件夹')
    await press(path.basename(scope.share))
    await text('只读')
    console.log('PASS sole authorized folder opens immediately, Back restores the directory chooser')
    await press(name)
    if(native){
      await nativeReader()
      await security({op:'grant',id:q.id,rights:rights('r'),docs:1})
      await press('协作')
      await text('暂时无法打开编辑器')
      await press('文件')
      await text('只读')
      await security({op:'revoke',id:q.id})
      await text('手动连接')
      await h.stop()
      console.log('PASS native fallback, editor unavailable with working file access and disconnect')
      return
    }
    await text('查看原文')
    await text('PreviewOK')
    console.log('PASS Android app, approved read-only login and formatted WebView preview')
    await security({op:'grant',id:q.id,rights:rights('-'),docs:0})
    await text('等待电脑开放目录')
    await security({op:'grant',id:q.id,rights:rights('w'),docs:1})
    await text('上传文件')
    await press('协作')
    // The virtual children of a WebView may be absent from a brief ADB
    // accessibility dump. On the fixed 720 x 1440, 300 dpi portrait AVD,
    // target the live note and its editable surface. Check the real Yjs file.
    await delay(1400)
    const web=await waitFor(nodes=>nodes.find(n=>n.class==='android.webkit.WebView'),'collaboration WebView')
    const [left,top,right,bottom]=web.rect
    if(right-left!==720||bottom-top<970)throw Error('Use the 720 x 1440 portrait test AVD at 300 dpi.')
    input('tap',web.x,top+215)
    await delay(900)
    input('tap',left+120,top+265)
    await delay(650)
    if(!snapshot().some(n=>n.class==='android.webkit.WebView'))throw Error('Expected the preview editor')
    const marker='LanPadQA15'
    input('text',marker)
    const folder=path.join(scope.dir,'.lanpad')
    const file=path.join(folder,fs.readdirSync(folder).find(n=>n.endsWith('.yjs')))
    await until(()=>{
      const doc=new Y.Doc()
      try{
        Y.applyUpdate(doc,fs.readFileSync(file))
        return doc.getText('note').toString().includes(marker)
      }finally{doc.destroy()}
    },12000)
    console.log('PASS Android WebView text input persisted in the desktop Yjs document')
    await security({op:'grant',id:q.id,rights:rights('r'),docs:0})
    await text('等待电脑授权')
    await security({op:'revoke',id:q.id})
    await text('手动连接')
    console.log('PASS Android preview closed on folder withdrawal, live grant, document downgrade and disconnect')
    await h.stop()
  }finally{await scope.dispose()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
