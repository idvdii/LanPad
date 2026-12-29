'use strict'
// Isolated services only. The fixtures provide separate temporary profiles,
// LANPAD_LOOPBACK_ONLY and a folder picker backed by synthetic paths.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {fixture, call, until} = require('./server-harness.cjs')
const wire = require('../home-wire')

process.env.LANPAD_TEST_HOME = '1'
const ip = '127.0.0.1'
const address = ip + ':17752'
const filename = '外出 #1 + 资料.txt'
const sample = Buffer.from('0123456789 · 同桌远程读取')
const picture = Buffer.from('47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b', 'hex')
const op = (app, action, params = {}, options = {}) =>
  call(app.local, '/home-access', {op: action, ...params}, {post: true, ...options})
async function home(app, action = 'state', params) {
  const result = await op(app, action, params)
  assert.equal(result.status, 200, 'Failed home operation ' + action)
  return result.json
}
const security = async app => (await call(app.local, '/security')).json
async function control(app, action, params = {}) {
  const result = await call(app.local, '/security', {op: action, ...params}, {post: true})
  assert.equal(result.status, 200, 'Failed local control ' + action)
}
const through = (app, id) => (route, query, options) => call(
  {base: app.local.base, headers: {Cookie: app.cookie}}, '/peer/' + id + route, query, options)
const connect = (visitor, code, remember, signal) =>
  op(visitor, 'connect', {remember: +remember}, {headers: {'X-Home-Invite': code}, signal})
function expectRejection(response) {
  assert(response.status >= 400 && response.status < 500, 'Expected refusal, got HTTP ' + response.status)
}
const online = app => until(async () => (await home(app)).online, 6000)
function checkExpiry(expires, start, duration) {
  // Allow a one-second tolerance for services that round to whole seconds.
  assert(Number.isSafeInteger(expires))
  assert(expires >= start + duration - 1000 && expires <= Date.now() + duration + 1000)
}

async function setup(t, lan = false) {
  const a = fixture(), b = fixture()
  t.after(() => Promise.all([a.dispose(), b.dispose()]))
  const folder = path.join(a.dir, '仅远程共享')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder, filename), sample)
  fs.writeFileSync(path.join(folder, '单点.gif'), picture)
  fs.writeFileSync(path.join(a.share, '局域网资料.txt'), 'Local only')
  const host = await a.start(lan ? a.share : 'empty', [folder])
  const visitor = await b.start('empty')
  const initial = await home(host)
  assert(!initial.enabled && !initial.online && !initial.until)
  assert.deepEqual(initial.options.map(x => x.ip), [ip])
  await home(host, 'folder')
  assert.equal((await home(host)).folder, fs.realpathSync(folder))
  await home(host, 'enable', {ip})
  await online(host)
  return {host, visitor, a, b, folder}
}

async function invitation(host) {
  const start = Date.now()
  const {code, expires} = await home(host, 'invite')
  // Check shape without echoing the actual credential even if a test fails.
  assert(/^LPH1\|127\.0\.0\.1:17752\|[A-F0-9]{64}\|[a-f0-9]{48}$/.test(code))
  checkExpiry(expires, start, 600000)
  const state = await home(host)
  assert.equal(state.until, expires)
  assert(!JSON.stringify(state).includes(code.split('|')[3]))
  return code
}

async function request({host, visitor, folder}, remember = false, signal) {
  const code = await invitation(host)
  const start = Date.now()
  const reply = connect(visitor, code, remember, signal)
  reply.catch(() => {}) // cancellation can win the race with the poll
  const pending = await until(async () => (await security(host)).pending.find(q => q.method === 'home'))
  assert.equal(pending.folder, fs.realpathSync(folder))
  assert.equal(pending.remember, remember)
  checkExpiry(pending.expire, start, 90000)
  assert(!JSON.stringify(pending).includes(code.split('|')[3]))
  const state = await home(host)
  assert.equal(state.active.length + state.trusted.length, 0)
  return {reply, code, id: pending.id}
}

async function approve(pair, requested, granted) {
  const {reply, code, id} = await request(pair, requested)
  await control(pair.host, 'approve', {id, remember: +granted})
  const result = await reply
  assert.equal(result.status, 200)
  const link = result.json
  assert.equal(link.addr, address)
  assert.equal(link.grant, '')
  assert.equal(link.saved, requested && granted)
  assert(!link.trusted && !link.token)
  const state = await home(pair.host)
  assert.equal(state.active.length, 1)
  assert.equal(state.until, 0)
  assert.equal(state.trusted.length, +link.saved)
  if(link.saved)assert.equal(state.trusted[0].approvedIp,ip)
  assert.equal((await home(pair.visitor)).saved.length, +link.saved)
  return {read: through(pair.visitor, link.id), session: state.active[0], code}
}

async function readFolder(read) {
  const result = await read('/info')
  assert.equal(result.status, 200)
  const info = result.json
  assert(info.ok && info.remote && !info.host && !info.docs && !info.reverse)
  assert(!info.trusted && !info.token)
  assert.equal(info.folders.length, 1)
  const [{id: fid, name, write, path: absolute}] = info.folders
  assert.equal(name, '仅远程共享')
  assert(!write && !absolute)
  const listing = await read('/list', {fid})
  assert.equal(listing.status, 200)
  assert.deepEqual(listing.json.map(row => row.name).sort(), [filename, '单点.gif'].sort())
  const query = {fid, path: filename}
  const file = await read('/download', query)
  assert.equal(file.status, 200)
  assert.deepEqual(file.data, sample)
  const head = await read('/download', query, {method: 'HEAD'})
  assert.equal(head.status, 200)
  assert.equal(head.data.length, 0)
  assert.equal(head.headers.etag, file.headers.etag)
  assert.equal(Number(head.headers['content-length']), sample.length)
  const stale = await read('/download', query, {headers: {Range:'bytes=1-2','If-Match':'"stale"'}})
  assert.equal(stale.status, 412)
  assert.equal(stale.data.length, 0)
  const partial = await read('/download', query, {headers: {Range: 'bytes=2-4'}})
  assert.equal(partial.status, 206)
  assert.equal(partial.headers['content-range'], 'bytes 2-4/' + sample.length)
  assert.equal(partial.data.toString(), '234')
  const preview = await read('/preview', {fid, path: '单点.gif'})
  assert.equal(preview.status, 200)
  assert.equal(preview.headers['content-type'], 'image/gif')
  assert.deepEqual(preview.data, picture)
  return fid
}

async function disconnected(read) {
  await until(async () => {
    const response = await read('/info')
    return response.status === 200 ? !response.json.ok : [400, 401, 403, 423, 502].includes(response.status)
  })
}

test('private address selection keeps carrier addresses and test fixtures out of ordinary home invitations', () => {
  const row = address => ({family: 'IPv4', internal: false, address})
  const options = wire.options({
    Ethernet: [row('100.78.1.4'), row('192.168.0.7')],
    'Tailscale': [row('100.78.1.8')],
    'vEthernet (switch)': [row('10.99.0.1')],
    Loopback: [{...row('10.0.2.2'), internal: true}]
  })
  assert.deepEqual(options.map(x => x.ip), ['100.78.1.8', '192.168.0.7'])
  const ticket = (host, port = 17752) => ['LPH1', host + ':' + port, 'A'.repeat(64), 'b'.repeat(48)].join('|')
  for (const host of ['100.64.0.1', '100.127.255.254', '10.0.2.2', '172.16.0.1', '192.168.0.7']) {
    assert.equal(wire.invitation(ticket(host)).ip, host)
  }
  for (const host of ['127.0.0.1', '100.64.0.0', '100.127.255.255', '100.100.100.100', '100.128.0.1',
    '172.32.0.1', '192.0.2.15', 'home.example', '::1']) {
    assert(!wire.invitation(ticket(host)))
  }
  assert(!wire.invitation(ticket('10.0.2.2', 17652)))
  assert(!wire.invitation(ticket('10.0.2.2').slice(0, -1)))
  assert(!wire.invitation(ticket('10.0.2.2') + '|extra'))
  assert(wire.invitation(ticket('127.0.0.1'), true))
  assert(!wire.invitation(ticket('10.0.2.2'), true))
})

test('remote approval and one read-only folder remain independent of ordinary LAN settings', async t => {
  const pair = await setup(t, true)
  const {host, folder, visitor} = pair
  const lan = host.info.folders[0].id
  await control(host, 'config', {approval: 0, minutes: 120, limit: 1024})
  await control(host, 'default', {id: lan, value: 'w'})
  const {read, session, code} = await approve(pair, false, false)
  const fid = await readFolder(read)
  assert.notEqual(fid, lan)
  expectRejection(await read('/list', {fid: lan}))
  expectRejection(await read('/mkdir', {fid, name: '不应创建'}, {post: true}))
  assert(!fs.existsSync(path.join(folder, '不应创建')))
  const local = await security(host)
  assert.equal(local.defaults[lan], 'w')
  assert.equal(local.users.length + local.incoming.length, 0)
  assert.deepEqual((await call(host.local, '/info')).json.folders, host.info.folders)
  await home(host, 'disconnect', {id: session.id})
  await disconnected(read)
  expectRejection(await connect(visitor, code, false))
})

test('cancelled invitation, manual denial and visitor cancellation grant nothing', async t => {
  const pair = await setup(t)
  const {host, visitor} = pair
  const code = await invitation(host)
  await home(host, 'cancel')
  assert.equal((await home(host)).until, 0)
  expectRejection(await connect(visitor, code, true))
  const denied = await request(pair, true)
  await control(host, 'deny', {id: denied.id})
  expectRejection(await denied.reply)
  const abort = new AbortController()
  const pending = await request(pair, true, abort.signal)
  abort.abort()
  await assert.rejects(pending.reply, {name: 'AbortError'})
  await until(async () => !(await security(host)).pending.length)
  const state = await home(host)
  assert.equal(state.active.length + state.trusted.length, 0)
  assert.equal((await home(visitor)).saved.length, 0)
})

test('the owner can approve a single visit without granting requested trust', async t => {
  const pair = await setup(t)
  const {read} = await approve(pair, true, false)
  await readFolder(read)
  assert.equal((await call(pair.host.local, '/info')).json.folders.length, 0)
})

test('consented trust survives disconnect and both restarts, revocation ends the next visit', async t => {
  const pair = await setup(t)
  const {host, visitor, a, b} = pair
  const start = Date.now()
  const {read, session} = await approve(pair, true, true)
  const [grant] = (await home(host)).trusted
  const [saved] = (await home(visitor)).saved
  assert.equal(session.trustId, grant.id)
  checkExpiry(grant.expires, start, 30 * 86400000)
  assert.equal(saved.expires, grant.expires)
  assert(!saved.token && !grant.token)
  await home(host, 'disconnect', {id: session.id})
  await disconnected(read)
  assert.equal((await home(host)).trusted.length, 1)
  await visitor.stop()
  await host.stop()
  const again = await a.start('empty')
  await online(again)
  const guest = await b.start('empty')
  assert.equal((await home(guest)).saved[0].id, saved.id)
  const link = await home(guest, 'connect', {id: saved.id})
  const resumed = through(guest, link.id)
  await readFolder(resumed)
  assert.equal((await security(again)).pending.length, 0)
  await home(again, 'revoke', {id: grant.id})
  await disconnected(resumed)
  const state = await home(again)
  assert.equal(state.trusted.length + state.active.length, 0)
  expectRejection(await op(guest, 'connect', {id: saved.id}))
  assert.equal((await security(again)).pending.length, 0)
})

test('forgetting an online home on the visitor removes the grant on both devices', async t => {
  const pair = await setup(t)
  const {read} = await approve(pair, true, true)
  const [saved] = (await home(pair.visitor)).saved
  await home(pair.visitor, 'forget', {id: saved.id})
  await disconnected(read)
  assert.equal((await home(pair.visitor)).saved.length, 0)
  await until(async () => !(await home(pair.host)).trusted.length)
})

test('a replacement directory with the original name does not inherit an active or remembered grant', async t => {
  const pair = await setup(t)
  const {a, host, visitor, folder} = pair
  const {read} = await approve(pair, true, true)
  const fid = await readFolder(read)
  const [{id}] = (await home(visitor)).saved
  // Move only this test's own fixture. Leave the original directory in place
  // under a different name so its file identity cannot be reused.
  const stage = fs.realpathSync(a.dir)
  assert.equal(path.dirname(stage), fs.realpathSync(__dirname))
  assert.match(path.basename(stage), /^stage-server-[a-zA-Z0-9]+$/)
  const old = path.join(stage, '原测试目录')
  assert.equal(fs.realpathSync(folder), path.join(stage, '仅远程共享'))
  assert(!fs.existsSync(old))
  fs.renameSync(folder, old)
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder, filename), '新建目录内的文件')
  const attempt = await read('/download', {fid, path: filename})
  assert(attempt.status >= 400, 'New directory inherited a previous download grant')
  await disconnected(read)
  assert.equal((await home(host)).active.length, 0)
  expectRejection(await op(visitor, 'connect', {id}))
  assert.equal((await security(host)).pending.length, 0)
})

for (const action of ['disable', 'lock']) {
  test(action + ' cuts off active remote access, clears outstanding invitations and forgets grants', async t => {
    const pair = await setup(t)
    const {host} = pair
    const {read} = await approve(pair, true, true)
    await invitation(host)
    if (action === 'lock') await control(host, 'lock')
    else await home(host, 'disable')
    await disconnected(read)
    const state = await home(host)
    assert(!state.online && !state.until)
    assert.equal(state.active.length + state.trusted.length, 0)
    if (action === 'lock') {
      assert(state.locked)
      await control(host, 'unlock')
      assert.equal((await home(host)).trusted.length, 0)
    } else {
      assert(!state.enabled)
      await host.stop()
      const restarted = await pair.a.start('empty')
      assert(!(await home(restarted)).enabled)
    }
  })
}

test('desktop keeps the original read-only scope when refreshing remote information', async () => {
  const folder={id:'b'.repeat(16),name:'出行资料',write:false}
  const info={ok:true,remote:true,host:false,docs:false,filesOnlySync:true,device:'家中电脑',
    room:'a'.repeat(64)+'.yjs',reverse:false,phone:false,folders:[folder]}
  const first=wire.scope(info)
  assert.deepEqual(first,info)
  assert.deepEqual(wire.scope({...info,unused:'synthetic',folders:[{...folder,extra:1}]},first),info)
  assert.equal(wire.scope({...info,device:'新的别名'},first).device,'新的别名')
  for (const patch of [{ok:false},{host:true},{remote:false},{reverse:null},{phone:1},{docs:true},
    {filesOnlySync:false},{nearbyLink:true},{trusted:null},{room:'f'.repeat(64)+'.yjs'},
    {device:'a\u202efoo'},{folders:[]},{folders:[folder,folder]}]) {
    assert.equal(wire.scope({...info,...patch},first),undefined)
  }
  for (const change of [{path:''},{path:null},{path:false},{path:'/sample'},{name:'新目录'},
    {id:'a'.repeat(16)},{write:0},{write:true}]) {
    assert.equal(wire.scope({...info,folders:[{...folder,...change}]},first),undefined)
  }
  const query='?fid='+folder.id+'&path=a%20b.txt'
  for (const method of ['GET','HEAD']) {
    assert(wire.permits(method,'/info',first))
    for (const api of ['/list','/preview','/download']) {
      assert(wire.permits(method,api+query,first))
      assert(wire.permits(method,api+query+'&t=0',first))
      for (const text of ['&fid='+folder.id,'&path=other','&write=1']) {
        assert(!wire.permits(method,api+query+text,first))
      }
      assert(!wire.permits('POST',api+query,first))
      assert(!wire.permits(method,api+'?fid=0000000000000000',first))
    }
  }
  const {Readable}=require('node:stream')
  const {relayInfo}=require('../home-guest')
  async function relay(value) {
    const stream=Readable.from([Buffer.from(JSON.stringify(value))])
    stream.statusCode=200
    let out
    await relayInfo({writeHead(status){assert.equal(status,200)},end(raw){out=JSON.parse(raw)}},stream,first)
    return out
  }
  assert.deepEqual(await relay({...info,token:'synthetic'}),info)
  assert.deepEqual(await relay({...info,docs:true}),{host:false,ok:false,folders:[]})
  await assert.rejects(relay({padding:'x'.repeat(16500)}))
})

test('a different PC identity stops connection before a pending invitation is consumed', async t => {
  const {host,visitor}=await setup(t)
  const code=await invitation(host)
  const fields=code.split('|')
  fields[2]=(fields[2][0]==='A'?'B':'A')+fields[2].slice(1)
  expectRejection(await connect(visitor,fields.join('|'),true))
  const state=await home(host)
  assert(state.until>Date.now())
  assert.equal((await security(host)).pending.length+state.active.length+state.trusted.length,0)
  assert.equal((await home(visitor)).saved.length,0)
  await home(host,'cancel')
})

test('one-time invitations, reviews, sessions and remembered access stop at their exact time limits', async t => {
  // Only override this Node test's Date.now. OS time, TLS verification and
  // other application processes retain the real clock.
  const cert=await require('selfsigned').generate([{name:'commonName',value:'LanPad Test'}],{
    keyType:'ec',curve:'P-256',algorithm:'sha256',
    extensions:[{name:'subjectAltName',altNames:[{type:7,ip}]}]
  })
  const real=Date.now, pending=new Map()
  let elapsed=0
  t.mock.method(Date,'now',()=>real()+elapsed)
  const profile={ip,cert:cert.cert,key:cert.private,folder:'出行资料',fid:'1'.repeat(16),
    trusted:[],until:Date.now()+365*86400000,fp:'A'.repeat(64)}
  const service=require('../home-listener')({pending,approvalChanged(){},log(){},current:()=>profile,
    ready:()=>true,label:()=>'家里',isolated:true,duration:()=>300000,
    updateTrust(fn){profile.trusted=fn(profile.trusted)},onFailure(){throw Error('Loopback service stopped')}})
  t.after(()=>service.stop())
  await service.start()
  const endpoint={base:'https://'+address,headers:{}}
  const login=headers=>call(endpoint,'/home-login',{},{post:true,headers})
  const invite=()=>({'X-Home-Invite':service.issue().code.split('|')[3],'X-Home-Remember':'1'})
  const expired=invite()
  elapsed+=600000
  assert.equal((await login(expired)).status,401)
  assert.equal(pending.size,0)
  const late=login(invite())
  const one=await until(()=>pending.values().next().value)
  elapsed+=90000
  one.finish(true,true)
  assert.equal((await late).status,403)
  assert.equal(service.active().length+profile.trusted.length,0)
  const consent=login(invite())
  const two=await until(()=>pending.values().next().value)
  two.finish(true,true)
  const result=await consent
  assert.equal(result.status,200)
  const {id,token,expires}=result.json.trusted
  assert(!JSON.stringify(profile.trusted).includes(token))
  assert(expires<=Date.now()+30*86400000)
  const session={...endpoint,headers:{Cookie:result.headers['set-cookie'][0].split(';')[0]}}
  assert((await call(session,'/info')).json.ok)
  elapsed+=300000
  assert(!(await call(session,'/info')).json.ok)
  const headers={'X-Home-Trust':id+'.'+token}
  elapsed+=expires-Date.now()-1000
  const again=await login(headers)
  assert.equal(again.status,200)
  assert.equal(service.active()[0].expire,expires)
  elapsed+=1000
  service.tick()
  assert.equal(service.active().length,0)
  assert.equal((await login(headers)).status,401)
  assert.equal(pending.size,0)
})

test('the opened file is checked again before sending response headers or bytes', async t => {
  const a=fixture()
  t.after(()=>a.dispose())
  const file=path.join(a.share,'领取资料.txt')
  fs.writeFileSync(file,sample)
  const original=fs.lstatSync(file,{bigint:true})
  const response={setHeader(){throw Error('Premature headers')},writeHead(){throw Error('Premature body')}}
  let verified=false
  const {stream}=require('../file-stream')
  await assert.rejects(stream({headers:{}},response,file,path.basename(file),false,opened=>{
    assert.equal(opened.dev,original.dev)
    assert.equal(opened.ino,original.ino)
    verified=true
    return false
  }),/文件或授权已变化/)
  assert(verified)
  assert.deepEqual(fs.readFileSync(file),sample)
})

test('missing system key prevents background restoration without overwriting the saved profile', async t => {
  const pair=await setup(t)
  await approve(pair,true,true)
  await pair.host.stop()
  const base=path.join(pair.a.dir,'.lanpad','home-test-v1')
  const ciphertext=fs.readFileSync(base+'.bin')
  fs.renameSync(base+'.key',base+'.unmounted')
  const host=await pair.a.start('empty',[pair.folder])
  const state=await home(host)
  assert(!state.enabled&&!state.online&&!state.trusted.length&&!state.saved.length)
  assert(state.notice.includes('无法读取'))
  expectRejection(await op(host,'folder'))
  expectRejection(await op(host,'invite'))
  assert(!fs.existsSync(base+'.key'))
  assert(fs.readFileSync(base+'.bin').equals(ciphertext))
  await host.stop()
  fs.renameSync(base+'.unmounted',base+'.key')
  const recovered=await pair.a.start('empty')
  await online(recovered)
  assert.equal((await home(recovered)).trusted.length,1)
})
