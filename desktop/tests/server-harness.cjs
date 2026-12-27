'use strict'
// Run the real service in its own process. Only the generated UI asset table
// is stubbed. No Electron, browser, paired devices or user profile required.
const assert = require('node:assert/strict')
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')

function fixture() {
  const dir = fs.mkdtempSync(path.join(__dirname, 'stage-server-'))
  const origin = path.resolve(__dirname, '..')
  const share = path.join(dir, '共享文件')
  fs.mkdirSync(share)
  for (const name of fs.readdirSync(origin).filter(n => n.endsWith('.js'))) {
    fs.copyFileSync(path.join(origin, name), path.join(dir, name))
  }
  fs.writeFileSync(path.join(dir, 'assets.json'), '{}')
  const children = new Set()
  async function start(root = share, queue = [], emulator = false, peerPort = null) {
    const child = spawn(process.execPath, [path.join(dir, 'server.js')], {
      cwd: dir, windowsHide: true,
      env: {...process.env, HOME: dir, USERPROFILE: dir, LANPAD_TEST: root,
        LANPAD_DESKTOP: '', LANPAD_TEST_DISCOVERY:peerPort===null?'':'1',LANPAD_TEST_PEER_PORT:String(peerPort||''),LANPAD_LOOPBACK_ONLY: '1', LANPAD_ANDROID_EMULATOR: emulator ? '1' : '',
        LANPAD_QUEUE: JSON.stringify(queue)}
    })
    children.add(child)
    let errors = ''
    child.stderr.on('data', data => {errors += data})
    child.once('exit', () => children.delete(child))
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {child.kill(); reject(Error('Service startup timeout'))}, 15000)
      let output = ''
      child.once('error', reject)
      child.once('exit', () => {clearTimeout(timer); reject(Error(errors || 'Service exited'))})
      child.stdout.on('data', data => {
        output += data
        if (output.includes('\n')) {clearTimeout(timer); resolve(output.trim())}
      })
    })
    const [url, pin, endpoint] = line.split(' ')
    assert.match(endpoint, /^127\.0\.0\.1:176\d\d$/)
    const {origin, hash} = new URL(url)
    const local = {base: origin, headers: {'X-Admin': hash.slice(1)}}
    const {headers, json: info} = await call(local, '/info')
    assert(info.host)
    const cookie = headers['set-cookie'][0].split(';')[0]
    const guest = {base: 'https://' + endpoint, headers: {}}
    async function stop() {
      if (!children.has(child)) throw Error('Service exited unexpectedly ' + errors)
      const exit = once(child, 'exit')
      await call(local, '/stop', {}, {post: true})
      const timer = setTimeout(() => child.kill(), 5000)
      try {assert.deepEqual(await exit, [0, null])} finally {clearTimeout(timer)}
      assert.equal(errors, '')
    }
    return {child, stop, local, guest, cookie, info, pin}
  }
  async function dispose() {
    await Promise.all([...children].map(async child => {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }))
    assert.equal(path.dirname(dir), __dirname)
    assert.match(path.basename(dir), /^stage-server-[a-zA-Z0-9]+$/)
    fs.rmSync(dir, {recursive: true, force: true, maxRetries: 4})
  }
  return {dir, share, start, dispose}
}

function call(session, route, query = {}, {post = false, body = '', headers = {}, method, signal} = {}) {
  const target = new URL(route, session.base)
  assert.equal(target.hostname, '127.0.0.1')
  target.search = new URLSearchParams(query).toString()
  const driver = target.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    // The test owns this ephemeral loopback service and its self-signed cert.
    const req = driver.request(target, {
      agent: false, rejectUnauthorized: false, method: method || (post ? 'POST' : 'GET'), signal,
      headers: {Origin: session.base, 'X-LanPad': '1', ...session.headers,
        ...(post ? {'Content-Length': Buffer.byteLength(body)} : {}), ...headers}
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.once('error', reject)
      res.once('end', () => {
        const data = Buffer.concat(chunks)
        resolve({headers: res.headers, status: res.statusCode, data,
          get json() {return JSON.parse(data.toString())}})
      })
    })
    req.setTimeout(15000, () => req.destroy(Error('Request timed out')))
    req.once('error', reject)
    req.end(body)
  })
}

async function until(check, timeout = 4000) {
  const end = Date.now() + timeout
  do {
    const value = await check()
    if (value) return value
    await delay(20)
  } while (Date.now() < end)
  throw Error('Timed out waiting for service state')
}

module.exports = {fixture, call, until}
