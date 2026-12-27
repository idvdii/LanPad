'use strict'
const fs = require('node:fs')
const path = require('node:path')

// Share only concurrent scans. Files can be changed by other applications,
// so a completed listing must never be used as a cache on the next refresh.
const scans = new Map()
function invalidate(directory) {scans.delete(directory)}

function metadata(directory, entries, active) {
  return new Promise((resolve, reject) => {
    const rows = new Array(entries.length)
    let index = 0, pending = 0
    // Keep the filesystem queue bounded even for a very large directory.
    function pump() {
      if (!active()) return reject(Error('读取已取消'))
      while (pending < 16 && index < entries.length) {
        const i = index++
        const name = entries[i].name
        pending++
        fs.lstat(path.join(directory, name), (error, file) => {
          pending--
          if (!error && (file.isDirectory() || file.isFile() && file.nlink === 1)) {
            rows[i] = {name, dir: file.isDirectory(), size: file.size, time: file.mtimeMs}
          }
          pump()
        })
      }
      if (!pending) resolve(rows.filter(Boolean))
    }
    pump()
  })
}

async function list(directory, visible, response) {
  let scan = scans.get(directory)
  if (!scan) {
    const readers = new Set()
    scan = {readers}
    scans.set(directory, scan)
    scan.result = fs.promises.readdir(directory, {withFileTypes: true})
      .then(entries => metadata(directory, entries.filter(e => (e.isFile() || e.isDirectory()) && visible(e.name)),
        () => readers.size > 0))
      .finally(() => {if (scans.get(directory) === scan) scans.delete(directory)})
  }
  const drop = () => scan.readers.delete(response)
  scan.readers.add(response)
  response.once('close', drop)
  try {return await scan.result}
  finally {
    response.off('close', drop)
    drop()
  }
}

module.exports = {list, invalidate}
