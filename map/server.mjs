import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT) || 3000
const host = process.env.HOST || '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  if (url.pathname === '/') {
    res.writeHead(302, {Location: '/map.html?mode=editor'})
    res.end()
    return
  }
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
  const filePath = path.resolve(root, rel)
  if (!filePath.startsWith(root + path.sep) && filePath !== root) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404)
    res.end('Not found')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, {'Content-Type': MIME[ext] || 'application/octet-stream'})
  fs.createReadStream(filePath).pipe(res)
})

server.listen(port, host, () => {
  console.log(`Vigil Square Map Editor running at http://${host}:${port}/map.html?mode=editor`)
})
