'use strict'
// Measure responsiveness of /info while another request lists a large folder.
// The absolute timings depend on the file system. Compare on the same host.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {setTimeout: delay} = require('node:timers/promises')
const {fixture, call} = require('./server-harness.cjs')

async function run() {
  const count = Number(process.argv[2] || 4000)
  assert(Number.isSafeInteger(count) && count >= 1 && count <= 50000)
  const test = fixture()
  try {
    for (let i = 0; i < count; i++) fs.writeFileSync(path.join(test.share, '样本-' + i + '.txt'), 'x')
    const host = await test.start()
    const listing = () => call(host.local, '/list', {fid: host.info.folders[0].id})
    assert.equal((await listing()).json.length, count)
    const runs = []
    for (let n = 0; n < 7; n++) {
      const began = performance.now()
      const folder = listing().then(res => ({elapsed: performance.now() - began, res}))
      await delay(5)
      const probe = performance.now()
      const reply = await call(host.local, '/info')
      const info = performance.now() - probe
      const {elapsed, res} = await folder
      assert.equal(reply.status, 200)
      assert.equal(res.json.length, count)
      runs.push({list: +elapsed.toFixed(1), info: +info.toFixed(1)})
    }
    const median = key => runs.map(r => r[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]
    console.log(JSON.stringify({count, runs, listMedianMs: median('list'), infoMedianMs: median('info')}))
    await host.stop()
  } finally {await test.dispose()}
}
run().catch(err => {console.error(err); process.exitCode = 1})
