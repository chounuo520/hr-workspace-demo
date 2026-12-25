'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const CHUNK = 4 * 1024 * 1024;
const LIMIT = 256 * 1024 * 1024;
const directories = new Set(['resumes', 'avatars', 'candidate-attachments', 'workspace-attachments', 'recovery']);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function safePath(name) {
  const parts = name.split('/');
  if (parts.length !== 2 || !directories.has(parts[0]) || !/^[a-zA-Z0-9_.-]+$/.test(parts[1]) || ['.', '..'].includes(parts[1])) {
    throw new Error('Invalid attachment path');
  }
  return parts;
}

class CloudStore {
  constructor({ url, key, directory, fetchImpl = fetch }) {
    if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) throw new Error('Invalid Supabase URL');
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.directory = directory;
    this.fetch = fetchImpl;
    this.current = null;
    this.known = new Set();
  }

  async request(route, options = {}) {
    const headers = { apikey: this.key, ...options.headers };
    // Legacy service-role JWTs need Authorization; new secret keys use apikey.
    if (!this.key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${this.key}`;
    const response = await this.fetch(this.url + route, { ...options, headers, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`Cloud storage request failed (${response.status})`);
    return response;
  }

  async read() {
    const rows = await (await this.request('/rest/v1/hr_workspace_state?id=eq.1&select=*')).json();
    if (!Array.isArray(rows) || rows.length > 1) throw new Error('Invalid cloud state');
    return rows[0] || null;
  }

  async assertCurrent() {
    const remote = await this.read();
    if (remote?.revision !== this.current?.revision) throw new Error('Cloud state changed in another process');
  }

  async initialize() {
    if (fs.readdirSync(this.directory).length) throw new Error('Cloud cache must be empty');
    this.current = await this.read();
    if (!this.current) return;
    if (!this.current.data?.admin || !this.current.files || typeof this.current.files !== 'object') throw new Error('Invalid saved workspace');
    let total = 0;
    for (const [name, entry] of Object.entries(this.current.files)) {
      const parts = safePath(name);
      if (!Number.isSafeInteger(entry.size) || entry.size < 0 || !Array.isArray(entry.chunks)) throw new Error('Invalid file manifest');
      total += entry.size;
      if (total > LIMIT || entry.chunks.length !== Math.ceil(entry.size / CHUNK)) throw new Error('Cloud workspace exceeds demo limit');
      const filename = path.join(this.directory, ...parts);
      fs.mkdirSync(path.dirname(filename), { recursive: true });
      const fd = fs.openSync(filename, 'wx');
      let length = 0;
      try {
        for (const digest of entry.chunks) {
          if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid object name');
          const bytes = Buffer.from(await (await this.request('/storage/v1/object/authenticated/hr-private/' + digest)).arrayBuffer());
          if (bytes.length > CHUNK || hash(bytes) !== digest) throw new Error('Attachment integrity check failed');
          fs.writeSync(fd, bytes);
          length += bytes.length;
          this.known.add(digest);
        }
      } finally { fs.closeSync(fd); }
      if (length !== entry.size) throw new Error('Attachment size check failed');
    }
    fs.writeFileSync(path.join(this.directory, 'hr-data.json'), JSON.stringify(this.current.data));
  }

  async commit() {
    const data = JSON.parse(fs.readFileSync(path.join(this.directory, 'hr-data.json'), 'utf8'));
    const files = {};
    let total = 0;
    for (const folder of [...directories].sort()) {
      const dir = path.join(this.directory, folder);
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir).sort()) {
        safePath(folder + '/' + name);
        const filename = path.join(dir, name);
        const stat = fs.lstatSync(filename);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Unexpected attachment type');
        total += stat.size;
        if (total > LIMIT) throw new Error('Cloud workspace exceeds 256 MB demo limit');
        const chunks = [];
        const stream = fs.createReadStream(filename, { highWaterMark: CHUNK });
        for await (const bytes of stream) {
          const digest = hash(bytes);
          chunks.push(digest);
          if (!this.known.has(digest)) {
            await this.request('/storage/v1/object/hr-private/' + digest, {
              method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' }, body: bytes
            });
            this.known.add(digest);
          }
        }
        files[folder + '/' + name] = { size: stat.size, chunks };
      }
    }
    if (this.current && JSON.stringify(data) === JSON.stringify(this.current.data) && JSON.stringify(files) === JSON.stringify(this.current.files)) return;
    const next = { id: 1, revision: crypto.randomUUID(), data, files, updated_at: new Date().toISOString() };
    // Upload immutable chunks first. Publish the entire manifest and records atomically.
    // Conditional update rejects competing Render instances during rolling deploys.
    const route = '/rest/v1/hr_workspace_state' + (this.current ? `?id=eq.1&revision=eq.${this.current.revision}` : '');
    const rows = await (await this.request(route, {
      method: this.current ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(next)
    })).json();
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].revision !== next.revision) throw new Error('Concurrent workspace update rejected');
    this.current = next;
  }
}

module.exports = { CloudStore, safePath };

