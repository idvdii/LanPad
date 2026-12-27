'use strict'

// A desktop-only or Android-only source archive must remain buildable.
// In a full checkout desktop/shared is the canonical copy. Check by default.
const fs = require('node:fs')
const path = require('node:path')
const desktop = path.resolve(__dirname, '../../../desktop/shared')
const mobile = path.resolve(__dirname, 'shared')

function syncShared({ write = false, optional = false } = {}) {
  if (optional && !fs.existsSync(desktop)) return
  const files = fs.readdirSync(desktop)
  const extra = fs.readdirSync(mobile).filter(name => !files.includes(name))
  const changed = []
  for (const name of files) {
    const source = path.join(desktop, name)
    const target = path.join(mobile, name)
    if (!fs.lstatSync(source).isFile() || (fs.existsSync(target) && !fs.lstatSync(target).isFile())) {
      throw Error('共享目录只允许普通文件，请检查 ' + name)
    }
    if (!fs.existsSync(target) || !fs.readFileSync(source).equals(fs.readFileSync(target))) {
      if (write) fs.copyFileSync(source, target)
      changed.push(name)
    }
  }
  if (extra.length) throw Error('请先核对手机端独有文件 ' + extra.join(', '))
  if (!write && changed.length) {
    throw Error('共享模块不一致 ' + changed.join(', ') +
      '。确认 desktop/shared 是最新版本后，在 android/app/editor 执行 node sync-shared.cjs --write')
  }
  console.log('共享模块一致，共 ' + files.length + ' 个文件')
}

if (require.main === module) syncShared({ write: process.argv.includes('--write') })
module.exports = syncShared
