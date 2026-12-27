const fs=require('fs'),p=require('path')
require('./sync-shared.cjs')({optional:true})
const args=process.argv.slice(2)
const check=args.includes('--check')
const modules=p.resolve(args.find(value=>value!=='--check')||p.join(__dirname,'node_modules'))
const outputs=new Map()
const es=require(p.join(modules,'esbuild'))
const build=es.buildSync({entryPoints:[p.join(__dirname,'main.js')],write:false,bundle:true,loader:{'.skin':'text'},target:'chrome58',nodePaths:[modules],minify:true,metafile:true,legalComments:'inline'})
const viewer=es.buildSync({entryPoints:[p.join(__dirname,'preview.js')],write:false,bundle:true,target:'chrome58',nodePaths:[modules],minify:true,metafile:true,legalComments:'inline'})
const js=build.outputFiles[0].text
const css=fs.readFileSync(p.join(modules,'quill/dist/quill.core.css'),'utf8')+fs.readFileSync(p.join(__dirname,'shared/blocks.css'),'utf8')+fs.readFileSync(p.join(__dirname,'phone.css'),'utf8')
const html=fs.readFileSync(p.join(__dirname,'template.html'),'utf8').replace('/*QUILL*/',()=>css).replace('/*APP*/',()=>js.replace(/<\/script/ig,'<\\/script'))
outputs.set('editor.html',html)
const preview=fs.readFileSync(p.join(__dirname,'preview.template.html'),'utf8').replace('/*PREVIEW*/',()=>fs.readFileSync(p.join(__dirname,'shared/docview.css'),'utf8')).replace('/*APP*/',()=>viewer.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
outputs.set('preview.html',preview)
const used=new Set()
for (const path of Object.keys({...build.metafile.inputs,...viewer.metafile.inputs})){
 let tail=path.split('node_modules/').pop()
 if(tail===path)continue
 used.add(tail.split('/').slice(0,tail[0]==='@'?2:1).join('/'))
}
let notices=fs.readFileSync(p.join(__dirname,'../licenses/notice.txt'),'utf8')
for (const pkg of [...used,'lucide'].sort()){
 const root=p.join(modules,pkg),name=fs.readdirSync(root).find(f=>/^licen[sc]e/i.test(f))
 if(!name){console.log('No license',pkg);continue}
 notices+='\n\n'+pkg+'\n'+fs.readFileSync(p.join(root,name),'utf8')
}
outputs.set('licenses.txt',notices)
const stale=[]
for(const [name,content] of outputs){
 const file=p.join(__dirname,'../assets',name)
 if(!check)fs.writeFileSync(file,content)
 else if(!fs.existsSync(file)||!fs.readFileSync(file).equals(Buffer.from(content)))stale.push(name)
}
if(stale.length)throw Error('安卓离线资源与源码不一致 '+stale.join(', ')+'。请按 android/BUILD.md 重新生成后再测试或打包。')
console.log(check?'PASS Android offline assets':'Editor size',html.length,'dependencies',used.size)
