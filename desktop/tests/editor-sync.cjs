'use strict'

const assert = require('node:assert/strict')

async function check() {
  const Y = await import('yjs')
  const { reconnectUpdate } = await import('../shared/sync.js')
  const host = new Y.Doc()
  const phone = new Y.Doc()
  host.getText('note').insert(0, '跨设备协作'.repeat(70000))
  host.getMap('titles').set('first', '初始文档')
  host.getText('note').delete(0, 5)
  function exchange(first = false) {
    const state = Y.encodeStateAsUpdate(host)
    Y.applyUpdate(phone, state, 'remote')
    const update = reconnectUpdate(phone, state, first)
    Y.applyUpdate(host, update)
    assert.equal(host.getText('note').toString(), phone.getText('note').toString())
    assert.deepEqual(host.getMap('titles').toJSON(), phone.getMap('titles').toJSON())
    return update
  }
  const original = Y.encodeStateAsUpdate(host).length
  const empty = new Uint8Array([0, 0])
  assert.deepEqual(exchange(true), empty)
  assert.deepEqual(exchange(), empty)
  phone.getText('note').delete(0, 1)
  const deletion = exchange()
  assert.ok(deletion.length > 2 && deletion.length < 200)
  assert.deepEqual(exchange(), empty)
  phone.getText('note').insert(0, '手机')
  host.getText('note').insert(0, '电脑')
  phone.getMap('titles').set('first', '离线更改')
  const edit = exchange()
  assert.ok(edit.length > 2 && edit.length < 250)
  assert.deepEqual(exchange(), empty)
  console.log('PASS first sync, offline deletion, concurrent reconnect, repeat ACK',
    { original, first: empty.length, deletion: deletion.length, edit: edit.length })
  // Reconnect different clients in a deterministic, uneven order. Each one
  // edits the same text and title map while the others are disconnected.
  const server = new Y.Doc()
  const clients = Array.from({ length: 3 }, () => new Y.Doc())
  let seed = 4783
  function random(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * n)
  }
  function reconnect(client) {
    const state = Y.encodeStateAsUpdate(server)
    Y.applyUpdate(client, state, 'remote')
    Y.applyUpdate(server, reconnectUpdate(client, state))
  }
  server.getText('doc').insert(0, '同桌'.repeat(40))
  clients.forEach(reconnect)
  for (let round = 0; round < 160; round++) {
    for (const device of [server, ...clients]) {
      const doc = device.getText('doc')
      const pos = random(doc.length + 1)
      if (random(2) && pos < doc.length) doc.delete(pos, Math.min(doc.length - pos, random(3) + 1))
      else doc.insert(pos, '修改' + round)
      device.getMap('titles').set('文档' + random(4), round)
    }
    reconnect(clients[random(clients.length)])
  }
  clients.forEach(reconnect)
  for (const client of clients) {
    reconnect(client)
    assert.equal(client.getText('doc').toString(), server.getText('doc').toString())
    assert.deepEqual(client.getMap('titles').toJSON(), server.getMap('titles').toJSON())
    assert.deepEqual(reconnectUpdate(client, Y.encodeStateAsUpdate(server)), empty)
  }
  console.log('PASS convergence after 160 rounds on 3 intermittently connected clients and 1 host')
}
check().catch(error => { console.error(error); process.exitCode = 1 })
