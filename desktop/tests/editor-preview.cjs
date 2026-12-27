'use strict'

// Load the packaged Android document viewer in Chromium with local in-memory
// fixtures. No local service, real file, network or Android bridge is needed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { zipSync, strToU8 } = require('fflate')
const CFB = require('cfb')
const assets = process.env.LANPAD_PHONE_ASSETS || path.resolve(__dirname, '../../android/app/assets')
const viewer = fs.readFileSync(path.join(assets, 'preview.html'))
const archive = data => Buffer.from(zipSync(Object.fromEntries(
  Object.entries(data).map(([name, xml]) => [name, strToU8(xml)])
)))

function dates(mac) {
  return archive({
    'xl/workbook.xml': '<workbook xmlns:r="urn:r"><workbookPr date1904="' + Number(mac) +
      '"/><sheets><sheet name="日期" r:id="s1"/><sheet name="空表" r:id="s2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="s1" Target="worksheets/1.xml"/>' +
      '<Relationship Id="s2" Target="worksheets/2.xml"/></Relationships>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="yyyy/mm/dd hh:mm:ss"/></numFmts>' +
      '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="165"/><xf numFmtId="21"/></cellXfs></styleSheet>',
    'xl/worksheets/1.xml': '<worksheet><sheetData><row r="1">' +
      '<c s="1"><v>' + (mac ? 39267 : 40729) + '</v></c><c s="2"><v>40729.5</v></c>' +
      '<c s="3"><v>0.75</v></c><c s="1"><v>60</v></c><c s="1"><v>1</v></c>' +
      '<c><f>SUM(A2:B2)</f></c><c t="s"/><c t="b"/><c t="b"><v>0</v></c>' +
      '</row><row r="5"><c><v>5</v></c></row><row><c><v>6</v></c></row></sheetData></worksheet>',
    'xl/worksheets/2.xml': '<worksheet><sheetData/></worksheet>'
  })
}

function ods() {
  return archive({
    'content.xml': '<doc xmlns:table="urn:table" xmlns:text="urn:text">' +
      '<table:table table:name="库存"><table:table-row table:number-rows-repeated="2">' +
      '<table:table-cell table:number-columns-repeated="2"/><table:table-cell><text:p>库存</text:p></table:table-cell>' +
      '</table:table-row><table:table-row table:number-rows-repeated="250000">' +
      '<table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table></doc>'
  })
}

function incompleteWorkbook() {
  const book = CFB.utils.cfb_new()
  const bof = [0x09, 0x08, 4, 0, 0, 6, 0x10, 0]
  const label = [0xfd, 0, 10, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0]
  CFB.utils.cfb_add(book, 'Workbook', Buffer.from([...bof, ...label, 10, 0, 0, 0]))
  return CFB.write(book, { type: 'buffer' })
}

async function boundaries() {
  const { readPreview } = await import('../shared/preview-bytes.js')
  const { limit } = await import('../shared/formats.js')
  assert.equal(limit('文档.PDF'), 96 * 1048576)
  assert.equal(limit('文本.tsv'), 8 * 1048576)
  assert.equal(limit('文档.odt'), 48 * 1048576)
  assert.deepEqual(await readPreview(new Response('ok'), '测试.txt', 2), new Uint8Array([111, 107]))
  await assert.rejects(readPreview(new Response('ok'), '测试.txt', 3), /大小已变化/)
  await assert.rejects(readPreview(new Response('123', { headers: { 'Content-Length': '1' } }), '表格.ods'), /大小已变化/)
  await assert.rejects(readPreview(new Response('error', { status: 404 }), '文件.md'), /目录权限/)
  const response = length => new Response('ok', {headers:{'Content-Length':length}})
  assert.deepEqual(await readPreview(response('2, 2'), '手机.md', 2), new Uint8Array([111, 107]))
  for(const invalid of ['2, 3', '2,', '2e0', '2.0', '-2', '0x2', '3, 3']){
    await assert.rejects(readPreview(response(invalid), '异常.md', 2), /大小已变化/)
  }
  let canceled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1048576)) },
    cancel() { canceled = true }
  })
  await assert.rejects(readPreview(new Response(stream), '大表.csv'), /预览上限/)
  assert.equal(canceled, true)
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 680 }, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(10000)
    const errors = []
    let filename, data
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = route.request().url()
      if (url === 'https://lanpad.invalid/preview.html') {
        return route.fulfill({ contentType: 'text/html;charset=utf-8', body: viewer })
      }
      if (url === 'https://lanpad.invalid/payload') {
        return route.fulfill({ contentType: 'application/octet-stream', headers: {
          'X-LanPad-Name': encodeURIComponent(filename), 'X-LanPad-Size': String(data.length)
        }, body: data })
      }
      errors.push('Unexpected request ' + url)
      return route.abort()
    })
    async function open(name, body) {
      filename = name
      data = Buffer.from(body)
      await page.goto('https://lanpad.invalid/preview.html')
      await page.locator('.pv-viewport').waitFor()
    }
    const sample = Array.from({ length: 5000 }, (_, i) =>
      Array.from({ length: 12 }, (_, j) => '列' + j + '-' + (i + 1)).join(',')).join('\n')
    await open('大表.csv', sample)
    const benchmark = await page.evaluate(() => ({
      dataCells: document.querySelectorAll('.pv-grid td').length,
      renderedMs: Math.round(performance.now())
    }))
    console.log('5000 × 12 CSV first viewport', benchmark)
    if (process.argv.includes('--measure-only')) return
    assert.ok(benchmark.dataCells <= 2048)
    const pager = page.locator('.pv-pager')
    const range = pager.locator('select')
    assert.equal(await pager.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    await range.selectOption({ index: await range.locator('option').count() - 1 })
    assert.equal(await page.locator('tbody tr').last().locator('td').last().textContent(), '列11-5000')
    assert.equal(await page.getByText('下一页').isDisabled(), true)
    await page.getByText('上一页').tap()
    assert.equal(await page.getByText('下一页').isDisabled(), false)
    await open('编号.csv', '尺寸,备注,尾列\r\n12"屏,"中文,逗号",\r\n"含""号","跨行\n内容",""')
    const row = i => page.locator('tbody tr').nth(i).locator('td').allTextContents()
    assert.deepEqual(await row(1), ['12"屏', '中文,逗号', ''])
    assert.deepEqual(await row(2), ['含"号', '跨行\n内容', ''])
    await open('空表.csv', '')
    await page.getByText('（空表格）').waitFor()
    await open('截断.csv', '1,"未闭合')
    await page.getByText('查看原文').tap()
    assert.equal(await page.locator('.pv-plain').textContent(), '1,"未闭合')
    await open('宽表.csv', new Array(129).fill('1').join(','))
    await page.locator('.pv-limit').waitFor()
    const text = '字'.repeat(99999) + '😀' + '乙'.repeat(100001)
    await open('长行.txt', text)
    let joined = ''
    const chunks = await range.locator('option').count()
    for (let i = 0; i < chunks; i++) {
      await range.selectOption({ index: i })
      const part = await page.locator('.pv-plain').textContent()
      assert.ok(!/[\ud800-\udbff]$/.test(part))
      joined += part
    }
    assert.equal(joined.length, text.length)
    assert.ok(joined === text)
    await open('日期.xlsx', dates(false))
    assert.deepEqual(await row(0), ['2011-07-05', '2011-07-05 12:00:00', '18:00:00',
      '1900-02-29', '1900-01-01', '=SUM(A2:B2)', '', '', 'FALSE'])
    assert.deepEqual((await row(5))[0], '6')
    await page.getByLabel('工作表').selectOption({ index: 1 })
    await page.getByText('（空表格）').waitFor()
    await open('另一套日期.xlsx', dates(true))
    assert.equal((await row(0))[0], '2011-07-05')
    await open('库存.ods', ods())
    assert.equal(await page.locator('tbody tr').count(), 2)
    assert.deepEqual(await row(1), ['', '', '库存'])
    await open('旧文件.xls', incompleteWorkbook())
    await page.locator('.pv-limit').waitFor()
    assert.deepEqual(await row(0), ['（未读取）'])
    await open('说明.md', '# 测试\n\n![图片](https://example.invalid/test)')
    assert.equal(await page.locator('img').count(), 0)
    assert.deepEqual(errors, [])
    console.log('PASS text, markdown, CSV quoting, pagination, XLSX dates, sparse ODS, incomplete XLS and size limits')
  } finally { await browser.close() }
}
boundaries().then(run).catch(error => { console.error(error); process.exitCode = 1 })
