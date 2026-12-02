import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';

const source = fileURLToPath(new URL('../dist/', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.woff2': 'font/woff2' };
const port = Number(process.env.INFERENCE_TRACE_PORT ?? 4173);
const host = process.env.INFERENCE_TRACE_HOST ?? '127.0.0.1';
createServer((request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = normalize(decodeURIComponent(url.pathname).replace(/^\/inference-trace(?=\/)/, ''));
    const file = join(source, path.endsWith('/') ? path + 'index.html' : path);
    if (!file.startsWith(source)) throw new Error('Invalid path');
    const stat = statSync(file);
    if (!stat.isFile()) throw new Error('Expected a file');
    const mime = types[extname(file)] ?? 'application/octet-stream';
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (range && (start > end || start >= stat.size)) {
      response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
      return;
    }
    response.writeHead(range ? 206 : 200, {
      'Content-Type': mime, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${stat.size}` } : {}),
    });
    if (request.method === 'HEAD' || !stat.size) response.end();
    else createReadStream(file, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, host, () => console.log(`http://${host}:${port}/inference-trace/`));
