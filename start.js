'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { Writable } = require('node:stream');
const { finished } = require('node:stream/promises');

// The existing file-based modules run against an isolated cache. No successful
// response leaves this gate until its records and attachments are durable.
class PendingResponse extends Writable {
  constructor(filename) {
    super();
    this.fd = fs.openSync(filename, 'wx');
    this.statusCode = 200;
    this.headers = {};
    this.bytes = 0;
  }
  writeHead(status, headers) { this.statusCode = status; Object.assign(this.headers, headers); return this; }
  setHeader(name, value) { this.headers[name] = value; }
  getHeader(name) { return this.headers[name]; }
  _write(chunk, encoding, callback) {
    this.bytes += chunk.length;
    if (this.bytes > 300 * 1024 * 1024) return callback(new Error('Response exceeds demo limit'));
    fs.write(this.fd, chunk, callback);
  }
  _destroy(error, callback) { fs.close(this.fd, closeError => callback(error || closeError)); }
}

function createGate(handler, store, { onFatal = () => setTimeout(() => process.exit(1), 100).unref() } = {}) {
  let queue = Promise.resolve();
  let failed = false;
  let pending = 0;
  return (req, res) => {
    if (failed || pending >= 40) { res.writeHead(503); res.end('服务暂不可用，请稍后重新登录'); return; }
    // Health checks bypass application sessions and return no business data.
    if (req.url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
    pending++;
    queue = queue.then(async () => {
      if (failed || req.destroyed) { if (!res.destroyed) { res.writeHead(503); res.end(); } return; }
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-response-'));
      const filename = path.join(folder, 'body');
      const response = new PendingResponse(filename);
      const done = finished(response);
      // Attach immediately so a streaming error is never an unhandled rejection.
      done.catch(() => {});
      const timer = setTimeout(() => response.destroy(new Error('Request timed out')), 180000);
      try {
        await store.assertCurrent();
        await handler(req, response);
        await done;
        clearTimeout(timer);
        await store.commit();
        if (!res.destroyed) {
          res.writeHead(response.statusCode, response.headers);
          const input = fs.createReadStream(filename);
          input.on('error', error => res.destroy(error));
          res.once('close', () => input.destroy());
          input.pipe(res);
          await finished(input).catch(() => {});
        }
      } catch {
        failed = true;
        response.destroy();
        if (!res.headersSent && !res.destroyed) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ error: '云端保存未能确认。请稍后重新登录并核对记录，避免重复提交。' }));
        } else if (!res.destroyed) res.destroy();
        console.error('Cloud transaction failed; restarting from durable state.');
        onFatal();
      } finally {
        clearTimeout(timer);
        await done.catch(() => {});
        fs.rmSync(folder, { recursive: true, force: true });
      }
    }).finally(() => { pending--; });
  };
}

async function start() {
  const cloud = process.env.HR_STORAGE === 'supabase';
  if (!cloud) {
    if (process.env.RENDER) throw new Error('Render requires HR_STORAGE=supabase');
    require('./server').listen(Number(process.env.PORT || 8787), '0.0.0.0');
    return;
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-cloud-'));
  process.env.HR_DATA_DIR = directory;
  const { CloudStore } = require('./cloud-store');
  const store = new CloudStore({ url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, directory });
  await store.initialize();
  const app = require('./server');
  await store.commit();
  const server = http.createServer(createGate(app.listeners('request')[0], store));
  server.requestTimeout = 180000;
  server.listen(Number(process.env.PORT || 8787), '0.0.0.0', () => console.log('HR workspace ready; Supabase persistence enabled.'));
}

if (require.main === module) start().catch(error => { console.error('Startup failed:', error.message); process.exitCode = 1; });
module.exports = { createGate, PendingResponse };

