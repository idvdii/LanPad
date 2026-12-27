'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const Y = require('yjs')

function lockWorkspace(file) {
  const lock = file + '.lock'
  const owner = String(process.pid)
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('协作空间的锁文件异常，请确认同桌已退出后检查数据目录')
    let active = true
    try {process.kill(pid, 0)} catch (error) {active = error.code !== 'ESRCH'}
    if (active) throw Error('此目录已在共享中，请先退出之前的同桌实例')
    fs.unlinkSync(lock)
  }
  fs.writeFileSync(lock, owner, {flag: 'wx', mode: 0o600})
  function release() {
    process.off('exit', release)
    try {if (fs.readFileSync(lock, 'utf8') === owner) fs.unlinkSync(lock)} catch {}
  }
  process.once('exit', release)
  return release
}

function load(db, file) {
  const tmp = file + '.tmp'
  if (fs.existsSync(file)) {
    const bytes = fs.readFileSync(file)
    try {Y.applyUpdate(db, bytes)}
    catch {throw Error('协作文档无法读取。原文件已保留，请检查 .lanpad 中的文档，或从自己的备份恢复。')}
    // Preserve any interrupted write separately. Its completeness is unknown.
    if (fs.lstatSync(tmp, {throwIfNoEntry: false})?.isFile()) {
      fs.renameSync(tmp, file + '.interrupted-' + crypto.randomBytes(8).toString('hex'))
    }
    return bytes
  }
  if (fs.existsSync(tmp)) {
    throw Error('发现未完成的协作文档保存记录。请先备份并检查 .lanpad 中的临时文件。')
  }
  db.getMap('titles').set('first', '我的第一篇文档')
  const bytes = Y.encodeStateAsUpdate(db)
  const fd = fs.openSync(tmp, 'wx', 0o600)
  try {
    try {fs.writeFileSync(fd, bytes); fs.fsyncSync(fd)}
    finally {fs.closeSync(fd)}
    fs.renameSync(tmp, file)
  } catch (error) {
    try {fs.unlinkSync(tmp)} catch {}
    throw error
  }
  return bytes
}

async function persist(file, bytes) {
  const tmp = file + '.tmp'
  const handle = await fs.promises.open(tmp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.promises.rename(tmp, file)
  } catch (error) {
    await fs.promises.unlink(tmp).catch(() => {})
    throw error
  }
}

// Every write owns one immutable snapshot and one version number. Never
// acknowledge edits received while a previous snapshot was being flushed.
module.exports = function openStore(base, root, onUpdate) {
  fs.mkdirSync(base, {recursive: true, mode: 0o700})
  const file = path.join(base, crypto.createHash('sha256').update(root).digest('hex') + '.yjs')
  const db = new Y.Doc()
  const release = lockWorkspace(file)
  let bytes, version = 0, saved = 0, writing = null
  try {bytes = load(db, file)}
  catch (error) {release(); db.destroy(); throw error}
  db.on('update', (update, origin) => {
    version++
    bytes = null
    onUpdate(update, origin)
  })
  function apply(update, origin) {
    const before = version
    const pending = () => db.store.pendingStructs || db.store.pendingDs
    // A late edit can unlock pending work from another editor. In that case
    // the combined event also belongs on the triggering editor's connection.
    Y.applyUpdate(db, update, pending() ? null : origin)
    if (version === before && pending()) {
      // Yjs queues out-of-order data silently until its dependency arrives.
      // Its encoded snapshot includes that queue even without an update event.
      version++
      bytes = null
    }
  }
  function snapshot() {return bytes ??= Y.encodeStateAsUpdate(db)}
  function save() {
    if (writing) return writing
    if (saved === version) return Promise.resolve(saved)
    const captured = version
    writing = persist(file, snapshot())
      .then(() => {saved = captured; return saved})
      .finally(() => {writing = null})
    return writing
  }
  async function flush() {
    // If the in-flight write failed, attempt the newest snapshot once more.
    if (writing) await writing.catch(() => {})
    return save()
  }
  return {file, db, apply, save, flush, snapshot, get version() {return version}}
}
