'use strict'

// One channel serves an entire workspace. A file-only subscriber receives
// events, but never the document, pending changes or cursor information.
module.exports = function createChannel({active, denied, budget, revoke}) {
  const clients = new Set()
  const open = client => client.readyState === 1
  const editing = client => open(client) && !client.filesOnly && client.user.docs

  function sendAll(message) {
    for (const client of clients) if (open(client)) client.send(message)
  }

  function broadcastDocument(sender, message) {
    for (const other of clients) {
      if (other !== sender && editing(other)) other.send(message)
    }
  }

  function updated(update, sender) {
    let packet
    for (const other of clients) {
      if (other === sender || !editing(other)) continue
      packet ??= Buffer.concat([Buffer.from([1]), update])
      other.send(packet)
    }
  }

  function acknowledge(version) {
    for (const client of clients) {
      if (client.pendingVersion !== undefined && client.pendingVersion <= version && editing(client)) {
        client.pendingVersion = undefined
        client.send('saved' + client.serial)
      }
    }
  }

  function join(client, user, filesOnly, store) {
    client.user = user
    client.filesOnly = filesOnly
    client.alive = true
    client.serial = 0
    clients.add(client)
    client.on('pong', () => {client.alive = true})
    client.on('error', () => client.terminate())
    client.on('close', () => {
      clients.delete(client)
      sendAll('count' + clients.size)
    })
    client.on('message', (bytes, binary) => {
      if (!active(user)) return client.terminate()
      if (!binary || !editing(client) || ![1, 2].includes(bytes[0])) return denied(user)
      if (!budget(user, 'updates', 1500)) return
      try {
        if (bytes[0] === 1) {
          store.apply(bytes.subarray(1), client)
          client.pendingVersion = store.version
          client.serial++
        } else {
          client.presence = bytes
          broadcastDocument(client, bytes)
        }
      } catch {
        revoke(user, '同步格式异常，已断开')
        client.close()
      }
    })
    if (editing(client)) {
      client.send(Buffer.concat([Buffer.from([0]), store.snapshot()]))
      for (const other of clients) if (editing(other) && other.presence) client.send(other.presence)
    } else {
      client.send('limited')
    }
    sendAll('count' + clients.size)
  }

  function heartbeat() {
    // A reconnect can leave an old socket waiting on an unreachable network.
    // Its timeout must not revoke a replacement with the same grant.
    const healthy = new Set([...clients].filter(c => c.alive && open(c)).map(c => c.user))
    for (const client of clients) {
      if (!open(client)) continue
      if (!client.alive) {
        if (!healthy.has(client.user)) revoke(client.user, '心跳超时，自动断开')
        client.terminate()
      } else {
        client.alive = false
        client.ping()
      }
    }
  }

  return {clients, sendAll, join, updated, acknowledge, heartbeat, saveError: () => broadcastDocument(null, 'error')}
}
