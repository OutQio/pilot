// hub/server.mjs — Pilot Hub: the small server on the iMac that upscales
// product photos with Upscayl for the Pilot extension.
//
// Runs as the macOS user `pilot`, listens on 127.0.0.1 only, and is reached
// from the internet solely through the `pilot` Cloudflare tunnel. Zero npm
// dependencies on purpose: the iMac also runs Biteora in production, and a
// node_modules tree here is one more thing to install, update and break.
//
//   GET  /health                      → { status, version, upscayl, queue, keyValid? }
//   POST /v1/upscale?quality=fast|best&maxDim=2000
//        headers: x-pilot-key, body: the raw image (jpeg / png / webp, ≤ 8 MB)
//        → 200 image/jpeg (or image/png when the source has transparency)

import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const VERSION = '1.0.1';
const HERE = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(HERE, '.env'));

const APP = '/Applications/Upscayl.app/Contents/Resources';
const CONFIG = Object.freeze({
  host        : '127.0.0.1',      // never on the LAN; the tunnel is the only way in
  port        : Number(process.env.PILOT_PORT || 4200),
  key         : process.env.PILOT_KEY || '',
  upscayl     : process.env.UPSCAYL_BIN    || `${APP}/bin/upscayl-bin`,
  models      : process.env.UPSCAYL_MODELS || `${APP}/models`,
  tmp         : path.join(HERE, 'tmp'),
  maxBytes    : 8_000_000,
  maxQueue    : 12,               // waiting + running; beyond this we answer 429
  // Cloudflare drops a proxied request after 100 s (error 524), so one job
  // must finish well inside that. The extension sends its images one by one.
  jobTimeoutMs: 95_000,
  // Why refuse big inputs? Upscayl's models always run at 4×, so the work
  // grows with the input's pixel count: on the M1 roughly 43 s per megapixel
  // with the best model and 17 s with the fast one. These caps keep a single
  // job under ~60 s, and a source this large is already sharp enough for Salla.
  maxInputSide: { fast: 1600, best: 1200 },
  maxOutputDim: 2000,             // matches REENCODE_MAX_DIM in the extension
});

// quality → Upscayl model. "fast" is ~2.5× quicker and still a big step up
// from a blurry supplier thumbnail; "best" is noticeably cleaner on text and edges.
const MODELS = { fast: 'upscayl-lite-4x', best: 'upscayl-standard-4x' };

if (CONFIG.key.length < 32) {
  console.error('PILOT_KEY is missing or shorter than 32 characters — refusing to start.');
  process.exit(1);
}
mkdirSync(CONFIG.tmp, { recursive: true });

// ── One job at a time ────────────────────────────────────────────────────────
// A plain promise chain is the whole queue. Running two Upscayl processes at
// once wouldn't be faster (they'd share the same GPU) and doubles peak memory.
let tail = Promise.resolve();
let pending = 0;
function enqueue(job) {
  pending++;
  const result = tail.then(job);
  tail = result.catch(() => {}).finally(() => { pending--; });
  return result;
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

function keyOk(given) {
  if (typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(CONFIG.key).digest();
  return crypto.timingSafeEqual(a, b);  // hashing first makes the lengths equal
}

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)     return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function exec(file, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 4_000_000 }, (err, stdout, stderr) =>
      err ? reject(Object.assign(err, { stderr })) : resolve(stdout));
  });
}

// sips ships with macOS and reads every format we accept; it's also how we
// resize, because upscayl-bin 2.15 ignores its own -w / -r flags.
async function imageInfo(file) {
  const out = await exec('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', file], 10_000);
  const get = k => out.match(new RegExp(`${k}:\\s*(\\S+)`))?.[1];
  return { w: Number(get('pixelWidth')), h: Number(get('pixelHeight')), alpha: get('hasAlpha') === 'yes' };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('image too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res, status, body, headers = {}) {
  const isJson = !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type' : isJson ? 'application/json' : headers['Content-Type'],
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

// ── The upscale job ──────────────────────────────────────────────────────────
async function upscale(buf, kind, { quality, maxDim }) {
  const id   = crypto.randomUUID();
  const src  = path.join(CONFIG.tmp, `${id}-in.${kind}`);
  const big  = path.join(CONFIG.tmp, `${id}-4x.png`);
  const out  = path.join(CONFIG.tmp, `${id}-out`);
  try {
    await fs.writeFile(src, buf);
    const info = await imageInfo(src);
    if (!info.w || !info.h) throw Object.assign(new Error('could not read the image'), { status: 415 });
    const limit = CONFIG.maxInputSide[quality];
    if (Math.max(info.w, info.h) > limit) {
      throw Object.assign(new Error(`image is already ${info.w}×${info.h}; ${quality} upscaling stops at ${limit} px`), { status: 422 });
    }

    // nice keeps the CPU side (decode/encode) behind Biteora's processes.
    await exec('/usr/bin/nice', ['-n', '10', CONFIG.upscayl,
      '-i', src, '-o', big, '-s', '4', '-m', CONFIG.models, '-n', MODELS[quality], '-f', 'png',
    ], CONFIG.jobTimeoutMs);

    // Shrink to the extension's cap and pick a compact format: JPEG unless the
    // product has a transparent background, which only PNG keeps here.
    // sips -Z also ENLARGES anything smaller than maxDim, so only pass it when
    // the 4× result is actually bigger than the cap.
    const format = info.alpha ? 'png' : 'jpeg';
    const dest   = `${out}.${format === 'png' ? 'png' : 'jpg'}`;
    const args   = 4 * Math.max(info.w, info.h) > maxDim ? ['-Z', String(maxDim)] : [];
    args.push('-s', 'format', format);
    if (format === 'jpeg') args.push('-s', 'formatOptions', '92');
    await exec('/usr/bin/sips', [...args, big, '--out', dest], 30_000);

    const result = await fs.readFile(dest);
    const after  = await imageInfo(dest);
    return { body: result, mime: `image/${format}`, from: info, to: after };
  } finally {
    for (const f of [src, big, `${out}.png`, `${out}.jpg`]) fs.rm(f, { force: true }).catch(() => {});
  }
}

// ── HTTP ─────────────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  const log = (status, extra = '') =>
    console.log(`${new Date().toISOString()} ${req.method} ${url.pathname} ${status} ${Date.now() - started}ms ${extra}`.trim());

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      const body = { status: 'ok', version: VERSION, upscayl: existsSync(CONFIG.upscayl), queue: pending };
      if (req.headers['x-pilot-key']) body.keyValid = keyOk(req.headers['x-pilot-key']);
      send(res, 200, body);
      return log(200);
    }

    if (req.method === 'POST' && url.pathname === '/v1/upscale') {
      if (!keyOk(req.headers['x-pilot-key'])) { send(res, 401, { error: 'wrong or missing team key' }); return log(401); }
      if (pending >= CONFIG.maxQueue) { send(res, 429, { error: 'the iMac is busy, try again in a minute' }); return log(429); }

      const quality = url.searchParams.get('quality') === 'best' ? 'best' : 'fast';
      const maxDim  = Math.min(CONFIG.maxOutputDim, Math.max(256, Number(url.searchParams.get('maxDim')) || CONFIG.maxOutputDim));
      const buf  = await readBody(req, CONFIG.maxBytes);
      const kind = sniff(buf);
      if (!kind) { send(res, 415, { error: 'send a JPEG, PNG or WebP image' }); return log(415); }

      // Why check before starting? Cloudflare gives up on a request after
      // 100 s (524), so a job queued behind others may have nobody left to
      // receive it. Running it anyway made every job after it late too, so
      // one slow upscale cascaded into 524s for the whole team.
      let gone = false;
      res.on('close', () => { if (!res.writableFinished) gone = true; });
      const r = await enqueue(() => {
        if (gone) throw Object.assign(new Error('client left before the job started'), { status: 499 });
        return upscale(buf, kind, { quality, maxDim });
      });
      send(res, 200, r.body, {
        'Content-Type' : r.mime,
        'X-Pilot-From' : `${r.from.w}x${r.from.h}`,
        'X-Pilot-To'   : `${r.to.w}x${r.to.h}`,
        'X-Pilot-Model': MODELS[quality],
      });
      return log(200, `${quality} ${r.from.w}x${r.from.h}→${r.to.w}x${r.to.h} ${(r.body.length / 1024) | 0}KB`);
    }

    send(res, 404, { error: 'not found' });
    log(404);
  } catch (e) {
    const status = e.status || (e.killed ? 504 : 500);
    if (res.destroyed) return log(status, `client gone: ${e.message}`);
    send(res, status, { error: status === 504 ? 'upscaling took too long' : e.message });
    log(status, (e.stderr || e.message || '').toString().split('\n').slice(-2).join(' '));
  }
});

server.requestTimeout = 300_000;  // a request may wait behind other team members' jobs
server.listen(CONFIG.port, CONFIG.host, () =>
  console.log(`${new Date().toISOString()} pilot-hub ${VERSION} listening on ${CONFIG.host}:${CONFIG.port}`));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
