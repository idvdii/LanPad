const fs=require('fs'),es=require('esbuild'),read=f=>fs.readFileSync(f,'utf8')
const bundle=(f,platform)=>es.buildSync({entryPoints:[f],bundle:true,platform,loader:{'.skin':'text'},minify:true,write:false,legalComments:'inline'}).outputFiles[0].text
fs.writeFileSync('assets.json',JSON.stringify({'/':[read('index.html'),200,'text/html'],'/app.js':[bundle('client.js','browser'),200,'application/javascript'],'/style.css':[read('node_modules/quill/dist/quill.snow.css')+read('style.css')+read('shared/docview.css')+read('viewer.css')+read('shared/blocks.css')+read('editor.css'),200,'text/css']}))
fs.writeFileSync('main.cjs',bundle('server.js','node'))
