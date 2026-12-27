'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {WebSocket} = require('ws')
const Y = require('yjs')
const {fixture, call, until} = require('./server-harness.cjs')
const openStore = require('../document-store')
const createChannel = require('../document-channel')

function setup(t) {
  const scope = fixture()
  t.after(() => scope.dispose())
  return scope
}
const post = (session, route, query, options) => call(session, route, query, {post: true, ...options})
async function grant(host, docs = false, mode = 'r') {
  const rights = JSON.stringify({[host.info.folders[0].id]: mode})
  const waiting = post(host.guest, '/login', {}, {headers: {'X-Pin': host.pin}})
  const pending = await until(async () => (await call(host.local, '/security')).json.pending[0])
  const approved = await post(host.local, '/security', {op: 'approve', id: pending.id, rights, docs: +docs})
  assert.equal(approved.status, 200)
  const login = await waiting
  assert.equal(login.status, 200)
  assert.equal(login.json.docs, docs)
  assert.equal(login.json.filesOnlySync, true)
  return {base: host.guest.base, id: pending.id, headers: {Cookie: login.headers['set-cookie'][0].split(';')[0]}}
}
async function openChannel(host, {files = false, guest} = {}) {
  const base = guest?.base || host.local.base
  const room = host.info.room + (files ? '?files=1' : '')
  const address = base.replace('http', 'ws') + '/sync/' + room
  assert.equal(new URL(address).hostname, '127.0.0.1')
  const ws = new WebSocket(address, {
    headers: {Origin: base, Cookie: guest?.headers.Cookie || host.cookie},
    rejectUnauthorized: false
  })
  const messages = []
  ws.on('message', (data, binary) => messages.push(binary ? data : data.toString()))
  const wait = predicate => until(() => messages.find(predicate))
  await wait(m => m === 'limited' || Buffer.isBuffer(m) && m[0] === 0)
  return {ws, messages, wait}
}

const through = (host, id) => ({
  session: {base: host.local.base, headers: {Cookie: host.cookie}},
  prefix: '/peer/' + id
})
async function pairHosts(initiator, recipient) {
  const grants = {[initiator.info.folders[0].id]: 'w'}
  const waiting = post(initiator.local, '/pair', {
    addr: recipient.guest.base + '#' + recipient.info.fingerprint,
    rights: JSON.stringify(grants)
  }, {headers: {'X-Pin': recipient.pin}})
  const pending = await until(async () => (await call(recipient.local, '/security')).json.pending[0])
  const rights = JSON.stringify({[recipient.info.folders[0].id]: 'r'})
  const approved = await post(recipient.local, '/security', {op: 'approve', id: pending.id, rights, docs: 1})
  assert.equal(approved.status, 200)
  const response = await waiting
  assert.equal(response.status, 200)
  const pair = response.json
  assert(pair.grant)
  const incoming = await until(async () => (await call(recipient.local, '/security')).json.incoming[0])
  return {direct: through(initiator, pair.id), reverse: through(recipient, incoming.id),
    id: pair.id, grant: pair.grant, user: pending.id}
}
const packet = bytes => Buffer.concat([Buffer.from([1]), bytes])
function transfer(session, fid, name, total, route = '/chunks') {
  const token = crypto.randomBytes(24).toString('hex')
  return (op, offset, data = '', digest) => {
    const query = {op}
    if (fid) query.fid = fid
    if (op === 'start' || op === 'status') Object.assign(query, {name, total})
    const headers = {'X-Transfer': token}
    if (op === 'append') {
      query.offset = offset
      headers['X-Digest'] = digest || crypto.createHash('sha256').update(data).digest('hex')
    }
    return post(session, route, query, {headers, body: data})
  }
}

function savedText(filename) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, fs.readFileSync(filename))
  return doc.getText('first').toString()
}

test('the desktop window starts on loopback outside browser-blocked ports', async t => {
  const host = await setup(t).start('empty')
  const url = new URL(host.local.base)
  assert.equal(url.hostname, '127.0.0.1')
  assert(Number(url.port) >= 49152 && Number(url.port) <= 65535)
  assert.match(host.guest.base, /^https:\/\/127\.0\.0\.1:176\d\d$/)
  await host.stop()
})

test('window binding retries busy and reserved ports only, without stale listeners or endless retries', async () => {
  const listenWindow = require('../window-listener')
  const {EventEmitter} = require('node:events')
  async function check(errors, expected, count) {
    const server = new EventEmitter()
    let attempts = 0, bound
    server.listen = (port, address) => {
      assert.equal(address, '127.0.0.1')
      assert(Number.isInteger(port) && port >= 49152 && port <= 65535)
      const code = errors[attempts++]
      assert(attempts <= count)
      bound = port
      queueMicrotask(() => code ? server.emit('error', Object.assign(Error(code), {code})) : server.emit('listening'))
    }
    server.address = () => ({port: bound})
    if (expected) await assert.rejects(listenWindow(server), {code: expected})
    else assert.equal(await listenWindow(server), bound)
    assert.equal(attempts, count)
    assert.equal(server.listenerCount('error'), 0)
    assert.equal(server.listenerCount('listening'), 0)
  }
  await check(['EADDRINUSE', 'EACCES'], null, 3)
  await check(['EADDRNOTAVAIL'], 'EADDRNOTAVAIL', 1)
  await check(Array(16).fill('EADDRINUSE'), 'EADDRINUSE', 16)
})

test('a stale socket timeout does not revoke a healthy replacement for the same device', () => {
  const revoked = []
  const channel = createChannel({revoke: user => revoked.push(user)})
  function fake(user, alive) {
    const client = {user, alive, readyState: 1, ping() {this.pinged = true}, terminate() {this.readyState = 3}}
    channel.clients.add(client)
    return client
  }
  const replacement = fake('phone', true)
  const stale = fake('phone', false)
  const offline = fake('computer', false)
  channel.heartbeat()
  assert.deepEqual(revoked, ['computer'])
  assert.equal(replacement.pinged, true)
  assert.equal(stale.readyState, 3)
  assert.equal(offline.readyState, 3)
})

test('immutable snapshots do not acknowledge newer edits while an older write is in flight', async t => {
  const scope = setup(t)
  const store = openStore(path.join(scope.dir, '.lanpad'), scope.share, () => {})
  const body = store.db.getText('first')
  body.insert(0, '第一段')
  const first = store.save()
  body.insert(body.length, '第二段')
  assert.equal(await first, 1)
  assert.equal(savedText(store.file), '第一段')
  assert.equal(store.version, 2)
  assert.equal(await store.flush(), 2)
  assert.equal(savedText(store.file), '第一段第二段')
})

test('out-of-order Yjs edits are durable before their dependencies arrive', async t => {
  const scope = setup(t)
  const events = [], changes = []
  const store = openStore(path.join(scope.dir, '.lanpad'), scope.share, (bytes, origin) => events.push({bytes, origin}))
  const source = new Y.Doc()
  source.on('update', update => changes.push(update))
  const text = source.getText('first')
  text.insert(0, '首段')
  text.insert(text.length, '末段')
  store.apply(changes[1], 'second')
  assert.equal(events.length, 0)
  assert.equal(await store.save(), 1)
  const restored = new Y.Doc()
  Y.applyUpdate(restored, fs.readFileSync(store.file))
  Y.applyUpdate(restored, changes[0])
  assert.equal(restored.getText('first').toString(), '首段末段')
  store.apply(changes[0], 'first')
  assert.equal(events.length, 1)
  assert.equal(events[0].origin, null)
  const viewer = new Y.Doc()
  Y.applyUpdate(viewer, events[0].bytes)
  assert.equal(viewer.getText('first').toString(), '首段末段')
})

test('out-of-order Yjs deletions survive the next save and repeated edits do not dirty the document', async t => {
  const scope = setup(t)
  const changes = []
  const store = openStore(path.join(scope.dir, '.lanpad'), scope.share, () => {})
  const source = new Y.Doc()
  source.on('update', value => changes.push(value))
  source.getText('first').insert(0, '删除末字')
  source.getText('first').delete(3, 1)
  store.apply(changes[1])
  assert.equal(await store.save(), 1)
  const restored = new Y.Doc()
  Y.applyUpdate(restored, fs.readFileSync(store.file))
  Y.applyUpdate(restored, changes[0])
  assert.equal(restored.getText('first').toString(), '删除末')
  store.apply(changes[0])
  const version = store.version
  store.apply(changes[0])
  assert.equal(store.version, version)
})

test('a failed initial load releases its lock and preserves the original document', async t => {
  const scope = setup(t)
  const base = path.join(scope.dir, '.lanpad')
  fs.mkdirSync(base)
  const file = path.join(base, crypto.createHash('sha256').update(fs.realpathSync(scope.share)).digest('hex') + '.yjs')
  fs.writeFileSync(file, 'bad data')
  const host = await scope.start('empty', [scope.share, scope.share])
  const failed = await post(host.local, '/create')
  assert.equal(failed.status, 400)
  assert.match(failed.json, /协作文档无法读取/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'bad data')
  assert(!fs.existsSync(file + '.lock'))
  const restored = new Y.Doc()
  restored.getText('first').insert(0, '恢复成功')
  fs.writeFileSync(file, Y.encodeStateAsUpdate(restored))
  assert.equal((await post(host.local, '/create')).status, 200)
  assert.equal(savedText(file), '恢复成功')
  await host.stop()
})

test('a restored 5.5-style workspace keeps ten documents, table cells and attachment copies', async t => {
  const source = setup(t)
  const profile = setup(t)
  const backup = path.join(source.dir, '合成备份')
  const filename = crypto.createHash('sha256').update(fs.realpathSync(source.share)).digest('hex') + '.yjs'
  const assets = path.join(backup, filename + '.assets')
  fs.mkdirSync(assets, {recursive: true})
  const doc = new Y.Doc()
  const attachments = []
  for (let i = 0; i < 10; i++) {
    const id = i === 0 ? 'first' : 'doc-' + i
    const table = 'grid-' + i
    const item = {id: crypto.randomBytes(24).toString('hex'), name: '材料 ' + i + '.txt'}
    attachments.push({id, table, item})
    const model = new Y.Map()
    const rows = new Y.Array(), cols = new Y.Array(), cells = new Y.Map()
    rows.insert(0, ['r'])
    cols.insert(0, ['c'])
    cells.set('r/c', new Y.Text('进度 ' + i))
    model.set('rows', rows)
    model.set('cols', cols)
    model.set('cells', cells)
    model.set('style', new Y.Map())
    model.set('head', true)
    doc.getMap('lp-tables').set(table, model)
    doc.getMap('titles').set(id, '例会 📝 ' + i)
    doc.getText(id).applyDelta([
      {insert: '第 ' + i + ' 次\n'}, {insert: {grid: table}},
      {insert: {attachment: item}}, {insert: '\n'}
    ])
    fs.writeFileSync(path.join(assets, item.id), '记录 ' + i)
    fs.writeFileSync(path.join(assets, item.id + '.name'), item.name)
  }
  const original = Buffer.from(Y.encodeStateAsUpdate(doc))
  fs.writeFileSync(path.join(backup, filename), original)
  // Restore to a different profile while preserving the actual shared path.
  const target = path.join(profile.dir, '.lanpad')
  fs.cpSync(backup, target, {recursive: true, force: false, errorOnExist: true})
  const host = await profile.start(source.share)
  const client = await openChannel(host)
  const restored = new Y.Doc()
  const snapshot = await client.wait(m => Buffer.isBuffer(m) && m[0] === 0)
  Y.applyUpdate(restored, snapshot.subarray(1))
  for (const [i, {id, table, item}] of attachments.entries()) {
    assert.equal(restored.getMap('titles').get(id), '例会 📝 ' + i)
    assert.deepEqual(restored.getText(id).toDelta(), doc.getText(id).toDelta())
    assert.equal(restored.getMap('lp-tables').get(table).get('cells').get('r/c').toString(), '进度 ' + i)
    const read = await call(host.local, '/asset', item)
    assert.equal(read.status, 200)
    assert.equal(read.data.toString(), '记录 ' + i)
  }
  client.ws.terminate()
  await host.stop()
  assert.deepEqual(fs.readFileSync(path.join(target, filename)), original)
  assert.deepEqual(fs.readFileSync(path.join(backup, filename)), original)
  doc.destroy()
  restored.destroy()
})

test('interrupted snapshots are retained without replacing the last readable file', async t => {
  const scope = setup(t)
  const base = path.join(scope.dir, '.lanpad')
  const filename = crypto.createHash('sha256').update(fs.realpathSync(scope.share)).digest('hex') + '.yjs'
  const file = path.join(base, filename)
  fs.mkdirSync(base)
  fs.writeFileSync(file + '.tmp', 'interrupted')
  const host = await scope.start('empty', [scope.share, scope.share])
  const failed = await post(host.local, '/create')
  assert.equal(failed.status, 400)
  assert.match(failed.json, /未完成/)
  assert(!fs.existsSync(file))
  assert(!fs.existsSync(file + '.lock'))
  assert.equal(fs.readFileSync(file + '.tmp', 'utf8'), 'interrupted')
  const doc = new Y.Doc()
  doc.getText('first').insert(0, '最后一次完整保存')
  fs.writeFileSync(file, Y.encodeStateAsUpdate(doc))
  assert.equal((await post(host.local, '/create')).status, 200)
  const kept = fs.readdirSync(base).filter(n => n.startsWith(filename + '.interrupted-'))
  assert.equal(kept.length, 1)
  assert.equal(fs.readFileSync(path.join(base, kept[0]), 'utf8'), 'interrupted')
  await host.stop()
  assert.equal(savedText(file), '最后一次完整保存')
  doc.destroy()
})

test('workspace selection uses directory boundaries and refuses files, nested roots and application data', async t => {
  const scope = setup(t)
  const folder = path.join(scope.dir, '.lanpad-shared')
  const child = path.join(folder, '照片')
  const profile = path.join(scope.dir, '.lanpad')
  const file = path.join(scope.dir, '示例.txt')
  fs.mkdirSync(child, {recursive:true})
  fs.writeFileSync(file, 'test')
  const host = await scope.start('empty', [file, folder, profile, child, folder])
  const pick = () => post(host.local, '/create')
  assert.match((await pick()).json, /请选择文件夹/)
  assert.equal((await pick()).status, 200)
  assert.match((await pick()).json, /应用的数据目录/)
  assert.match((await pick()).json, /目录重复/)
  assert.match((await pick()).json, /目录重复/)
  assert.equal((await call(host.local, '/info')).json.folders.length, 1)
  await host.stop()
})

test('disk failure prevents false acknowledgements and exit, then a retry saves the pending change', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const base = path.join(scope.dir, '.lanpad')
  const file = path.join(base, fs.readdirSync(base).find(n => n.endsWith('.yjs')))
  const writer = await openChannel(host)
  const doc = new Y.Doc()
  doc.getText('first').insert(0, '不能丢失')
  fs.mkdirSync(file + '.tmp')
  writer.ws.send(packet(Y.encodeStateAsUpdate(doc)))
  await writer.wait(m => m === 'error')
  const stopped = await post(host.local, '/stop')
  assert.equal(stopped.status, 400)
  assert.match(stopped.json, /未能保存/)
  assert.equal((await call(host.local, '/info')).json.ok, true)
  assert(!writer.messages.includes('saved1'))
  assert.equal(savedText(file), '')
  fs.rmdirSync(file + '.tmp')
  await writer.wait(m => m === 'saved1')
  assert.equal(savedText(file), '不能丢失')
  writer.ws.terminate()
  await host.stop()
})

test('shutdown flushes a final accepted edit without waiting for the periodic save', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const writer = await openChannel(host)
  const reader = await openChannel(host)
  const doc = new Y.Doc()
  doc.getText('first').insert(0, '最后输入')
  writer.ws.send(packet(Y.encodeStateAsUpdate(doc)))
  await reader.wait(m => Buffer.isBuffer(m) && m[0] === 1)
  await host.stop()
  const reopened = await scope.start()
  const check = await openChannel(reopened)
  const loaded = new Y.Doc()
  Y.applyUpdate(loaded, check.messages.find(Buffer.isBuffer).subarray(1))
  assert.equal(loaded.getText('first').toString(), '最后输入')
  await reopened.stop()
})

test('isolated host exposes only loopback and returns no discovered devices', async t => {
  const scope = setup(t)
  const host = await scope.start()
  assert.deepEqual(host.info.urls, [new URL(host.guest.base).host])
  assert.deepEqual((await post(host.local, '/discover')).json, [])
  assert.equal(host.info.filesOnlySync, true)
  await host.stop()
})

test('emulator alias is opt-in and served through the loopback listener', async t => {
  const scope = setup(t)
  const host = await scope.start(scope.share, [], true)
  const alias = '10.0.2.2:' + new URL(host.guest.base).port
  assert.deepEqual(host.info.urls, [alias])
  assert.equal((await call(host.guest, '/info', {}, {headers: {Host: alias}})).status, 200)
  assert.deepEqual((await post(host.local, '/discover')).json, [])
  await host.stop()
})

test('concurrent directory reads filter hidden entries, refresh after changes and respect revocation', async t => {
  const scope = setup(t)
  fs.writeFileSync(path.join(scope.share, '.hidden'), 'ignored')
  fs.writeFileSync(path.join(scope.share, '笔记.txt'), 'abc')
  fs.mkdirSync(path.join(scope.share, '相册'))
  const host = await scope.start()
  const guest = await grant(host)
  const fid = host.info.folders[0].id
  const query = {fid, path: ''}
  const listing = () => call(guest, '/list', query)
  for (const result of await Promise.all([listing(), listing(), listing()])) {
    assert.equal(result.status, 200)
    assert.deepEqual(result.json.map(row => row.name).sort(), ['相册', '笔记.txt'].sort())
    assert.equal(result.json.find(row => row.name === '笔记.txt').size, 3)
  }
  assert.equal((await post(guest, '/mkdir', {...query, name: '新目录'})).status, 403)
  fs.writeFileSync(path.join(scope.share, '笔记.txt'), 'abcde')
  assert.equal((await listing()).json.find(row => row.name === '笔记.txt').size, 5)
  assert.equal((await post(host.local, '/mkdir', {...query, name: '新目录'})).status, 200)
  assert((await listing()).json.some(row => row.name === '新目录' && row.dir))
  await post(host.local, '/security', {op: 'folder', id: guest.id, fid, value: '-'})
  assert.equal((await listing()).status, 403)
  await host.stop()
})

test('chunk retries keep offsets, reject incorrect digests and never replace an existing original', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const guest = await grant(host, false, 'w')
  const fid = host.info.folders[0].id
  const name = '进度.txt'
  const file = path.join(scope.share, name)
  const task = transfer(guest, fid, name, 6)
  assert.equal((await task('start')).json.offset, 0)
  assert.equal((await task('append', 0, 'abc', 'incorrect')).status, 400)
  assert.equal((await task('status')).json.offset, 0)
  assert.equal((await task('append', 0, 'abc')).json.offset, 3)
  assert.equal((await task('start')).json.offset, 3)
  assert.equal((await task('append', 0, 'abc')).status, 400)
  assert.equal((await task('finish')).status, 400)
  assert.equal((await task('append', 3, '123')).json.offset, 6)
  assert(!fs.existsSync(file))
  fs.writeFileSync(file, '先前的文件')
  assert.equal((await task('finish')).status, 400)
  assert.equal(fs.readFileSync(file, 'utf8'), '先前的文件')
  fs.renameSync(file, file + '.bak')
  assert.equal((await task('finish')).json.done, true)
  assert.equal((await task('finish')).json.done, true)
  assert.equal((await task('status')).json.name, name)
  assert.equal(fs.readFileSync(file, 'utf8'), 'abc123')
  assert(!fs.readdirSync(scope.share).some(name => name.startsWith('.lanpad-part-')))
  await host.stop()
})

test('editing access can change without discarding a file transfer, but losing write access cancels it', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const guest = await grant(host, true, 'w')
  const fid = host.info.folders[0].id
  const files = await openChannel(host, {guest, files: true})
  const writer = await openChannel(host, {guest})
  const task = transfer(guest, fid, '测试.txt', 6)
  assert.equal((await task('start')).status, 200)
  assert.equal((await task('append', 0, 'abc')).json.offset, 3)
  const change = (docs, level) => post(host.local, '/security',
    {op: 'grant', id: guest.id, rights: JSON.stringify({[fid]: level}), docs: +docs})
  assert.equal((await change(false, 'w')).status, 200)
  await files.wait(m => m === 'folders')
  await until(() => writer.ws.readyState === WebSocket.CLOSED)
  assert.equal(files.ws.readyState, WebSocket.OPEN)
  assert.equal((await task('status')).json.offset, 3)
  assert.equal((await task('append', 3, 'def')).json.offset, 6)
  assert.equal((await change(false, 'r')).status, 200)
  assert.deepEqual(fs.readdirSync(scope.share), [])
  assert.equal((await task('finish')).status, 403)
  assert.equal((await change(true, 'w')).status, 200)
  assert.equal((await task('status')).status, 400)
  await host.stop()
})

test('two desktop hosts can stream in both directions, send chunks over the return channel and disconnect', async t => {
  const a = setup(t), b = setup(t)
  fs.writeFileSync(path.join(a.share, '手机相片.jpg'), 'abcdefghij')
  fs.writeFileSync(path.join(b.share, '示例.txt'), '0123456789')
  const first = await a.start()
  const second = await b.start()
  const {direct, reverse, id} = await pairHosts(first, second)
  const forwardInfo = (await call(direct.session, direct.prefix + '/info')).json
  assert(forwardInfo.docs && !forwardInfo.reverse && !forwardInfo.folders[0].write)
  const backInfo = (await call(reverse.session, reverse.prefix + '/info')).json
  assert(backInfo.reverse && !backInfo.docs && backInfo.folders[0].write)
  const forward = await call(direct.session, direct.prefix + '/download',
    {fid: forwardInfo.folders[0].id, path: '示例.txt'}, {headers: {Range:'bytes=2-4'}})
  assert.equal(forward.status, 206)
  assert.equal(forward.data.toString(), '234')
  for (const result of await Promise.all(Array.from({length: 18}, () => call(direct.session,
    direct.prefix + '/download', {fid: forwardInfo.folders[0].id, path: '示例.txt'}, {headers: {Range:'bytes=2-4'}})))) {
    assert.equal(result.status, 206)
    assert.equal(result.data.toString(), '234')
  }
  const fid = backInfo.folders[0].id
  const back = await call(reverse.session, reverse.prefix + '/preview', {fid, path:'手机相片.jpg'},
    {headers: {Range:'bytes=2-4'}})
  assert.equal(back.status, 206)
  assert.equal(back.headers['content-range'], 'bytes 2-4/10')
  assert.equal(back.data.toString(), 'cde')
  const bytes = Buffer.alloc(2 * 1024 * 1024 + 71, 69)
  const task = transfer(reverse.session, fid, '双向传输.bin', bytes.length, reverse.prefix + '/chunks')
  assert.equal((await task('start')).status, 200)
  assert.equal((await task('append', 0, bytes)).json.offset, bytes.length)
  assert.equal((await task('finish')).json.done, true)
  assert(fs.readFileSync(path.join(a.share, '双向传输.bin')).equals(bytes))
  assert((await call(reverse.session, reverse.prefix + '/list', {fid})).json.some(row => row.name === '双向传输.bin'))
  assert.equal((await post(first.local, '/disconnect', {id})).status, 200)
  assert.equal((await post(first.local, '/disconnect', {id})).status, 200)
  await until(async () => !(await call(second.local, '/security')).json.incoming.length)
  assert.equal((await call(direct.session, direct.prefix + '/info')).json.ok, false)
  assert.equal((await call(reverse.session, reverse.prefix + '/info')).json.ok, false)
  await first.stop()
  await second.stop()
})

test('cancelling an outgoing pairing removes the pending request on both hosts', async t => {
  const a = setup(t), b = setup(t)
  const first = await a.start()
  const second = await b.start()
  const controller = new AbortController()
  const pending = post(first.local, '/pair', {addr: second.guest.base}, {
    headers: {'X-Pin': second.pin}, signal: controller.signal
  })
  const canceled = assert.rejects(pending, {name: 'AbortError'})
  await until(async () => (await call(second.local, '/security')).json.pending.length === 1)
  controller.abort()
  await canceled
  await until(async () => (await call(second.local, '/security')).json.pending.length === 0)
  for (const service of [first, second]) {
    const state = (await call(service.local, '/security')).json
    assert(!state.users.length && !state.incoming.length)
  }
  const {direct} = await pairHosts(first, second)
  assert.equal((await call(direct.session, direct.prefix + '/info')).json.ok, true)
  await post(second.local, '/security', {op: 'lock'})
  await until(async () => !(await call(direct.session, direct.prefix + '/info')).json.ok)
  assert.deepEqual((await call(first.local, '/security')).json.users, [])
  await first.stop()
  await second.stop()
})

test('an approval cannot silently discard a selected folder removed during review', async t => {
  const scope = setup(t), host = await scope.start()
  const id = host.info.folders[0].id
  const joining = post(host.guest, '/login', {}, {headers: {'X-Pin': host.pin}})
  const request = await until(async () => (await call(host.local, '/security')).json.pending[0])
  assert.equal((await post(host.local, '/remove', {fid:id})).status, 200)
  const stale = await post(host.local, '/security', {op:'approve', id:request.id, rights:JSON.stringify({[id]:'r'}), docs:0})
  assert.equal(stale.status, 400)
  assert.match(stale.json, /文件夹已变化/)
  const state = (await call(host.local, '/security')).json
  assert.equal(state.pending.length, 1)
  assert.equal(state.users.length, 0)
  await post(host.local, '/security', {op:'deny', id:request.id})
  assert.equal((await joining).status, 400)
  await host.stop()
})

test('owner receives a prompt and withdrawal without exposing approval traffic to visitors', async t => {
  const scope = setup(t), host = await scope.start()
  const guest = await grant(host, true)
  const visitor = await openChannel(host, {guest})
  const local = await openChannel(host)
  t.after(() => {visitor.ws.terminate(); local.ws.terminate()})
  const joining = post(host.guest, '/login', {}, {headers: {'X-Pin': host.pin}})
  await local.wait(m => m === 'requests')
  const pending = (await call(host.local, '/security')).json.pending[0]
  assert(pending)
  local.messages.length = 0
  await post(host.local, '/security', {op:'deny', id:pending.id})
  await local.wait(m => m === 'requests')
  assert.equal((await joining).status, 400)
  assert.equal((await call(host.local, '/security')).json.pending.length, 0)
  assert(!visitor.messages.includes('requests'))
  assert(!visitor.messages.some(m => typeof m === 'string' && m.includes(pending.id)))
  await host.stop()
})

test('desktop pairing distinguishes rejected approval from a host that has paused sharing', async t => {
  const a = setup(t), b = setup(t)
  const first = await a.start()
  const second = await b.start()
  const pair = () => post(first.local, '/pair', {addr: second.guest.base}, {headers: {'X-Pin': second.pin}})
  const waiting = pair()
  const pending = await until(async () => (await call(second.local, '/security')).json.pending[0])
  await post(second.local, '/security', {op:'deny', id:pending.id})
  assert.match((await waiting).json, /拒绝连接或未及时审批/)
  await post(second.local, '/security', {op:'lock'})
  assert.match((await pair()).json, /对方已暂停共享/)
  await first.stop()
  await second.stop()
})

test('zero-length files and local saves honor destination names and collisions', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const fid = host.info.folders[0].id
  const task = transfer(host.local, fid, '空白.txt', 0)
  assert.equal((await task('start')).status, 200)
  assert.equal((await task('finish')).json.done, true)
  assert.equal(fs.statSync(path.join(scope.share, '空白.txt')).size, 0)
  for (const expected of ['下载.txt', '下载 (1).txt']) {
    const sink = transfer(host.local, '', '下载.txt', 4, '/sink')
    assert.equal((await sink('start')).status, 200)
    assert.equal((await sink('append', 0, 'test')).json.offset, 4)
    assert.equal((await sink('finish')).json.name, expected)
    assert.equal(fs.readFileSync(path.join(scope.dir, 'Downloads', 'LanPad', expected), 'utf8'), 'test')
  }
  await host.stop()
})

test('attachments remain separate from shared originals, observe size limits and lose access with documents', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const guest = await grant(host, true, 'w')
  const fid = host.info.folders[0].id
  const name = '文件.txt'
  const query = {fid, name, path: name}
  assert.equal((await post(guest, '/upload', {fid, name}, {body: 'original'})).status, 200)
  assert.equal((await post(guest, '/upload', {fid, name}, {body: 'duplicate'})).status, 400)
  const copy = (await post(guest, '/attach', query)).json
  const attached = (await post(guest, '/attach', {name}, {body: 'phone'})).json
  assert.equal((await post(guest, '/delete', {fid, path: name})).status, 200)
  assert.equal((await call(guest, '/asset', copy)).data.toString(), 'original')
  assert.equal((await call(guest, '/asset', attached)).data.toString(), 'phone')
  const filename = path.join(scope.share, name)
  fs.writeFileSync(filename, '')
  fs.truncateSync(filename, 50 * 1024 ** 2 + 1)
  assert.equal((await post(host.local, '/security', {op:'config', approval:1, minutes:120, limit:50})).status, 200)
  assert.equal((await post(guest, '/attach', query)).status, 413)
  await post(host.local, '/security', {op: 'grant', id: guest.id, rights: JSON.stringify({[fid]: 'r'}), docs: 0})
  assert.equal((await call(guest, '/asset', copy)).status, 403)
  assert.equal((await call(guest, '/list', {fid})).status, 200)
  await host.stop()
})

test('range streaming handles media seeks, HEAD, invalid ranges, stale versions and empty originals', async t => {
  const scope = setup(t)
  const name = "演示(1)'s.mp4"
  const original = path.join(scope.share, name)
  fs.writeFileSync(original, '0123456789')
  fs.writeFileSync(path.join(scope.share, 'empty.txt'), '')
  const host = await scope.start()
  const guest = await grant(host)
  const fid = host.info.folders[0].id
  const read = (range, method = 'GET', pathname = name) => call(guest,
    pathname === name ? '/preview' : '/download', {fid, path: pathname},
    {headers: range ? {Range: range} : {}, method})
  const full = await read()
  assert.equal(full.status, 200)
  assert.equal(full.data.toString(), '0123456789')
  assert.equal(full.headers['content-type'], 'video/mp4')
  assert.match(full.headers['content-disposition'], /%281%29%27s\.mp4/)
  const part = await read('bytes=3-5')
  assert.equal(part.status, 206)
  assert.equal(part.headers['content-range'], 'bytes 3-5/10')
  assert.equal(part.data.toString(), '345')
  assert.equal((await read('bytes=-4')).data.toString(), '6789')
  assert.equal((await read('bytes=8-100')).data.toString(), '89')
  const head = await read('bytes=3-', 'HEAD')
  assert.equal(head.data.length, 0)
  assert.equal(head.headers['content-length'], '7')
  for (const range of ['bytes=-', 'bytes=-0', 'bytes=9-8', 'bytes=50-', 'bytes=3-4,6-9']) {
    const result = await read(range)
    assert.equal(result.status, 416)
    assert.equal(result.headers['content-range'], 'bytes */10')
    assert.equal(result.data.length, 0)
  }
  assert.equal((await read('bytes=0-', 'GET', 'empty.txt')).status, 416)
  assert.equal((await read(null, 'GET', 'empty.txt')).headers['content-length'], '0')
  fs.appendFileSync(original, 'extra')
  const stale = await call(guest, '/download', {fid, path: name}, {headers: {'If-Match': full.headers.etag}})
  assert.equal(stale.status, 412)
  await host.stop()
})

test('file subscription gets events but no snapshots, edits or presence until collaboration opens', async t => {
  const scope = setup(t)
  const host = await scope.start()
  const guest = await grant(host, true)
  const files = await openChannel(host, {files: true, guest})
  const writer = await openChannel(host)
  const reader = await openChannel(host, {guest})
  assert(files.messages.includes('limited'))
  const doc = new Y.Doc()
  doc.getText('first').insert(0, '跨端测试')
  const update = packet(Y.encodeStateAsUpdate(doc))
  writer.ws.send(update)
  writer.ws.send(Buffer.from([2, 0]))
  await reader.wait(m => Buffer.isBuffer(m) && m[0] === 2)
  await writer.wait(m => m === 'saved1')
  writer.ws.send(update)
  writer.ws.send(Buffer.from([1, 0, 0]))
  await writer.wait(m => m === 'saved3')
  const fid = host.info.folders[0].id
  assert.equal((await post(host.local, '/mkdir', {fid, name: '新增目录'})).status, 200)
  await files.wait(m => m === 'files')
  await reader.wait(m => m === 'files')
  assert(!files.messages.some(Buffer.isBuffer))
  assert.equal(reader.messages.filter(m => Buffer.isBuffer(m) && m[0] === 1).length, 1)
  const store = path.join(scope.dir, '.lanpad')
  const filename = fs.readdirSync(store).find(n => n.endsWith('.yjs'))
  const loaded = new Y.Doc()
  Y.applyUpdate(loaded, fs.readFileSync(path.join(store, filename)))
  assert.equal(loaded.getText('first').toString(), '跨端测试')
  assert.equal((await post(host.local, '/security', {op: 'revoke', id: guest.id})).status, 200)
  await until(() => [files, reader].every(c => c.ws.readyState === WebSocket.CLOSED))
  writer.ws.terminate()
  await host.stop()
})
