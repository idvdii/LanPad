'use strict'

// Exercise the actual offline phone bundle without a service, device or network.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const Y = require('yjs')
const assets = process.env.LANPAD_PHONE_ASSETS || path.resolve(__dirname, '../../android/app/assets')
const editor = fs.readFileSync(path.join(assets, 'editor.html'))
const frame = (type, data) => Buffer.concat([Buffer.from([type]), data]).toString('base64')

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 680 }, isMobile: true, hasTouch: true
    })
    page.setDefaultTimeout(5000)
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      if (route.request().url() === 'https://lanpad.invalid/editor.html') {
        return route.fulfill({ contentType: 'text/html;charset=utf-8', body: editor })
      }
      errors.push('Unexpected request ' + route.request().url())
      return route.abort()
    })
    await page.addInitScript(() => {
      window.sent = []
      window.Pad = { ready() {}, inside() {}, send: packet => window.sent.push(packet) }
    })
    const host = new Y.Doc()
    const receive = (type, payload) => page.evaluate(s => window.rx(s), frame(type, payload))
    const drain = async () => {
      const updates = await page.evaluate(() => window.sent.splice(0))
      return updates.map(data => {
        const bytes = Buffer.from(data, 'base64')
        assert.equal(bytes[0], 1)
        Y.applyUpdate(host, bytes.subarray(1))
        return bytes.length
      })
    }
    const change = async fn => {
      const prev = Y.encodeStateVector(host)
      host.transact(fn)
      await receive(1, Y.encodeStateAsUpdate(host, prev))
    }
    const cell = key => page.getByLabel('单元格 ' + key, { exact: true }).first()
    const action = key => page.locator('.lp-grid').first().getByRole('button', { name: key, exact: true })
    const openPicker = () => page.locator('[data-name=table]').tap()
    const confirm = () => page.locator('.lp-pick-controls .lp-primary').tap()
    const number = label => page.getByRole('spinbutton', { name: label })
    host.getMap('titles').set('first', '手机协作')
    host.getText('note').insert(0, '跨设备协作'.repeat(70000))
    await page.goto('https://lanpad.invalid/editor.html')
    await receive(0, Y.encodeStateAsUpdate(host))
    assert.deepEqual(await drain(), [3], 'Initial response is only a type byte and an empty update')
    await page.locator('#documents button').first().tap()
    await openPicker()
    await number('行数').fill('0')
    await confirm()
    await page.locator('.lp-pick-cover').waitFor()
    await number('行数').fill('2')
    await number('列数').fill('2')
    await page.locator('.lp-pick-grid button').last().dispatchEvent('pointerenter', { pointerType: 'mouse' })
    await confirm()
    await cell('B2').waitFor()
    assert.equal(await page.locator('.lp-grid textarea').count(), 4)
    const width = await page.locator('.lp-grid .tablebar').evaluate(n => n.scrollWidth - n.clientWidth)
    assert.ok(width <= 1, 'Table tools overflow 320px by ' + width)
    await drain()
    const table = Array.from(host.getMap('lp-tables').values())[0]
    const cells = table.get('cells')
    const rows = table.get('rows')
    const cols = table.get('cols')
    const field = (r, c) => cells.get(rows.get(r) + '/' + cols.get(c))
    const a1 = field(0, 0)
    await cell('A1').fill('甲乙')
    assert.equal((await drain()).length, 1, 'Text and modified time should share a packet')
    assert.equal(a1.toString(), '甲乙')
    await cell('A1').evaluate(n => n.setSelectionRange(1, 1))
    await change(() => a1.insert(2, '丙'))
    assert.equal(await cell('A1').evaluate(n => n.selectionStart), 1)
    await cell('A1').evaluate(n => {
      n.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      n.value = '甲中文乙丙'
      n.setSelectionRange(3, 3)
      n.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    })
    await change(() => {
      a1.insert(a1.length, '远端')
      table.set('lead', true)
    })
    await cell('A1').evaluate(n => n.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
    await drain()
    assert.equal(a1.toString(), '甲中文乙丙远端')
    assert.equal(await cell('A1').inputValue(), a1.toString())
    await cell('B2').evaluate(n => {
      const data = new DataTransfer()
      data.setData('text/plain', '一\t二\n三\t四')
      n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }))
    })
    await cell('C3').waitFor()
    await drain()
    assert.equal(cells.size, 9, 'Pasted extension should create shared identities for every new cell')
    assert.equal(field(2, 2).toString(), '四')
    await action('撤销表格操作').tap()
    await cell('C3').waitFor({ state: 'detached' })
    await action('重做表格操作').tap()
    await cell('C3').waitFor()
    await drain()
    assert.equal(field(2, 2).toString(), '四')
    await cell('A1').tap()
    await action('更多表格操作').tap()
    await action('向右合并').tap()
    await cell('B1').waitFor({ state: 'detached' })
    await drain()
    await change(() => field(0, 1).insert(0, '保留'))
    assert.equal(await cell('B1').inputValue(), '保留')
    await change(() => field(0, 1).delete(0, 2))
    await cell('B1').waitFor({ state: 'detached' })
    await receive(0, Y.encodeStateAsUpdate(host))
    assert.deepEqual(await drain(), [3])
    await page.evaluate(() => {
      window.syncBlocked('无法继续同步，请保留本地内容。')
      window.syncState('已同步')
    })
    assert.equal(await page.locator('#detail .state').textContent(), '同步暂停')
    assert.equal(await cell('A1').evaluate(n => n.readOnly), true)
    assert.equal(await page.locator('#title').evaluate(n => n.readOnly), true)
    assert.equal(await page.locator('#editor .ql-editor').getAttribute('contenteditable'), 'false')
    await page.locator('#back').tap()
    assert.equal(await page.locator('#new').isDisabled(), true)
    assert.deepEqual(await drain(), [])
    // Exercise the old WebView fallback even when the test browser ships
    // native Base64 support. Malformed input must fail closed for this page.
    await page.addInitScript(() => {
      Uint8Array.fromBase64 = undefined
      Uint8Array.prototype.toBase64 = undefined
    })
    await page.reload()
    await receive(0, Y.encodeStateAsUpdate(host))
    assert.deepEqual(await drain(), [3])
    await page.locator('#documents button').first().tap()
    assert.equal(await cell('A1').inputValue(), '甲中文乙丙远端')
    await page.evaluate(() => window.rx(''))
    assert.equal(await page.locator('#detail .state').textContent(), '同步暂停')
    assert.equal(await cell('A1').evaluate(n => n.readOnly), true)
    assert.deepEqual(errors, [])
    console.log('PASS phone picker, 320px, IME + concurrent edit, paste, undo/redo, merge, reconnect and read-only recovery')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
