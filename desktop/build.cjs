'use strict'
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const {version} = require('./package.json')

// Text inserted directly into assets.json must match a clean checkout even
// when a Windows editor has saved an HTML or CSS file with CRLF line breaks.
function read(file) {
  return fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n')
}

function bundle(entry, platform) {
  return esbuild.buildSync({
    absWorkingDir: __dirname, entryPoints: [entry], platform, bundle: true,
    loader: {'.skin': 'text'}, minify: true, write: false, legalComments: 'inline'
  }).outputFiles[0].text
}

function build() {
  const styles = [
    'node_modules/quill/dist/quill.snow.css', 'workspace.css', 'style.css',
    'shared/docview.css', 'viewer.css', 'shared/blocks.css', 'editor.css'
  ].map(read).join('')
  const assets = {
    '/': [read('index.html').replaceAll('__VERSION__', version), 200, 'text/html'],
    '/app.js': [bundle('client.js', 'browser'), 200, 'application/javascript'],
    '/style.css': [styles, 200, 'text/css']
  }
  fs.writeFileSync(path.join(__dirname, 'assets.json'), JSON.stringify(assets))
  // The server imports the generated asset table at bundle time.
  fs.writeFileSync(path.join(__dirname, 'main.cjs'), bundle('server.js', 'node'))
}

if (require.main === module) build()
module.exports = build
