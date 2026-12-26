// Tiny static file server for local use: node serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url)), port = +process.argv[2] || 8080;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.gz': 'application/gzip', '.wasm': 'application/wasm' };
createServer(async (req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!(path + sep).startsWith(root)) { res.writeHead(403).end(); return }
  try {
    const body = await readFile(path.endsWith(sep) ? path + 'index.html' : path);
    res.writeHead(200, { 'content-type': types[extname(path)] || (path.endsWith(sep) ? types['.html'] : 'application/octet-stream') }).end(body);
  } catch { res.writeHead(404).end('Not found') }
}).listen(port, () => console.log(`Hockey card scanner: http://localhost:${port}`));
