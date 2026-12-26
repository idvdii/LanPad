const {run}=require('./harness.cjs'),assert=require('node:assert/strict')
run(async pg=>{
 const byName=n=>pg.locator('#list .name').filter({hasText:n}).first()
 const click=async n=>{await byName(n).click();await pg.locator('#viewer[open]').waitFor()}
 const close=async()=>{await pg.locator('#dismiss').click();await pg.waitForTimeout(90)}
 const content=async t=>pg.locator('#screen').getByText(t,{exact:false}).first().waitFor()
 const snap=async name=>{await pg.waitForTimeout(280);await pg.screenshot({path:name+'.png'})}
 await snap('shelf')
 for(const [n,v] of [['说明.txt','这是普通文本'],['中文旧编码.txt','编码自动识别成功'],['空文件.txt','空文件'],['联系表.csv','引号,逗号'],['会议纪要.md','会议纪要'],['工作周报.docx','两个平台协作'],['演示文稿.pptx','项目进展'],['项目进度.xlsx','安卓端'],['不可解析.docx','格式']]){
  await click(n)
  await pg.waitForFunction(()=>document.querySelector('.pv-viewport')||document.querySelector('.pv-feedback')?.textContent!=='正在读取文件…')
  await pg.waitForTimeout(150)
  console.log(n,(await pg.locator('#screen').innerText()).slice(0,64).replace(/\s+/g,' '))
  await content(v)
  if(n.endsWith('.md')){
   assert.equal(await pg.locator('#screen h1').count(),1);assert.equal(await pg.locator('#screen img').count(),0)
   await pg.locator('#screen button').filter({hasText:'查看原文'}).click();await content('**重要事项**')
  }
  if(n==='工作周报.docx'){
   assert(await pg.locator('#screen img').first().evaluate(img=>img.naturalWidth>0));await snap('docx')
  }
  if(n.endsWith('.pptx')){
   await snap('pptx');await pg.locator('#screen').getByText('下一页').click();await content('第 2 页');await pg.keyboard.press('ArrowRight');await content('第 3 页')
  }
  if(n.endsWith('.xlsx')){await pg.locator('#screen select').selectOption({index:1});await content('同步验证')}
  await close()
 }
 await click('宽幅图片.png');await pg.waitForFunction(()=>document.querySelector('#screen img')?.naturalWidth===4200)
 await pg.locator('#screen img').dblclick();assert((await pg.locator('.pv-actions').innerText()).includes('250%'));await close()
 await click('电影片段.mp4')
 await pg.waitForFunction(()=>document.querySelector('#screen video')?.currentTime>0)
 await pg.locator('#screen video').evaluate(v=>{v.currentTime=15;v.pause()})
 await pg.waitForFunction(()=>document.querySelector('#screen video')?.readyState>=2)
 await snap('movie');await close()
 await click('归档.pdf');await pg.locator('#screen iframe').waitFor();await pg.waitForTimeout(1400);await snap('pdf');await close()
 await pg.locator('#mkdir').click();await pg.locator('.lp-entry-dialog input').fill('临时目录');await pg.locator('.lp-entry-dialog').getByText('取消').click()
 console.log('PASS Desktop preview, navigation and text input')
}).catch(e=>{console.error(String(e.message).slice(0,385));process.exitCode=1})
