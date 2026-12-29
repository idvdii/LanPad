'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {pipeline} = require('node:stream/promises')

const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp',mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm',ogv:'video/ogg',mkv:'video/x-matroska',avi:'video/x-msvideo','3gp':'video/3gpp',ts:'video/mp2t',m2ts:'video/mp2t',mpeg:'video/mpeg',mpg:'video/mpeg',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',wav:'audio/wav',flac:'audio/flac',aac:'audio/aac',opus:'audio/ogg',heic:'image/heic',heif:'image/heif'}

// LanPad clients request a single interval. An invalid range must not silently
// turn into a download of the entire original file.
function interval(range, size) {
  if (range === undefined) return {start: 0, end: size - 1}
  const parts = /^bytes=(\d*)-(\d*)$/i.exec(range)
  if (!parts || !size || (!parts[1] && !parts[2])) return null
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]))
  const end = parts[1] && parts[2] ? Math.min(size - 1, Number(parts[2])) : size - 1
  return start <= end ? {start, end} : null
}

async function stream(req, res, filename, name, preview, verifyOpen) {
  const ext = path.extname(name).slice(1).toLowerCase()
  const type = Object.hasOwn(types, ext) ? types[ext] : null
  if (preview && !type) throw Error('此格式无法预览')
  // Metadata, ETag and bytes must all refer to the same open file.
  const file = await fs.promises.open(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    // Remote authorization must still match after the asynchronous open.
    // Keep ordinary LAN validators unchanged for resumable transfers.
    const stat = await file.stat({bigint: !!verifyOpen})
    if (res.destroyed) return
    if (!stat.isFile() || Number(stat.nlink) !== 1) throw Error('请选择普通文件')
    if (verifyOpen && !verifyOpen(stat)) throw Error('文件或授权已变化')
    const size = Number(stat.size)
    const {dev, ino, mtimeMs, ctimeMs} = stat
    const etag = '"' + crypto.createHash('sha256').update([dev, ino, size, stat.mtimeNs ?? mtimeMs, stat.ctimeNs ?? ctimeMs].join(':')).digest('hex') + '"'
    const match = req.headers['if-match']
    if (match && match !== '*' && match !== etag) {
      res.writeHead(412)
      return res.end()
    }
    res.setHeader('ETag', etag)
    res.setHeader('Accept-Ranges', 'bytes')
    const range = req.headers.range
    const bounds = interval(range, size)
    if (!bounds) {
      res.writeHead(416, {'Content-Range': 'bytes */' + size})
      return res.end()
    }
    const {start, end} = bounds
    const length = end - start + 1
    const encoded = encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    res.setHeader('Content-Type', preview ? type : 'application/octet-stream')
    res.setHeader('Content-Disposition', (preview ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encoded)
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    res.writeHead(range ? 206 : 200, {'Content-Length': length})
    if (!size || req.method === 'HEAD') return res.end()
    const source = file.createReadStream({start, end, autoClose: false})
    await pipeline(source, res, {end: false})
    if (source.bytesRead !== length) return res.destroy()
    res.end()
  } finally {
    await file.close()
  }
}

module.exports = {types, stream}
