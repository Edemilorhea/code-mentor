// The one reading server: every report the user opens is served from here, at /r/<id>/, with its own 頁內問答.
// There is never a second one: the server holds ~/.code-mentor/shelf.lock while it runs, and `open` reuses it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { runBuild, rootOf, viewerStamp } from '@edemilorhea/code-mentor/api';
import { ask, qaDir, state as qaState } from './qa.mjs';
import { answerQueue, pool } from './answer-queue.mjs';
import { HOME, LOCK, REPORTS, STATE, VERSION, alive, readJson, reportDir, reportId, writeJson } from './home.mjs';

const T = (name) => fs.readFileSync(new URL(`../templates/${name}`, import.meta.url), 'utf8');
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.css': 'text/css' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sendJson = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };

function postJson(req, res, handle) {
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if ((origin !== undefined && origin !== `http://${req.headers.host}`) || (site && site !== 'same-origin')) return sendJson(res, 403, { error: '只接受同來源請求' });
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type'] || '')) return sendJson(res, 415, { error: '只接受 UTF-8 application/json' });
  const chunks = [];
  let bytes = 0;
  req.on('data', (chunk) => {
    if (res.writableEnded) return;
    bytes += chunk.length;
    if (bytes > 64000) return sendJson(res, 413, { error: '請求過大' });
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (res.writableEnded || res.destroyed) return;
    let body;
    try {
      body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    } catch { return sendJson(res, 400, { error: '請傳送有效的 UTF-8 JSON 物件' }); }
    try { sendJson(res, 200, handle(body)); } catch (e) { sendJson(res, e.status || 400, { error: e.message }); }
  });
}

// Only one server: the lock file is created exclusively. A lock left by a server that died is taken over.
function takeLock() {
  fs.mkdirSync(HOME, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); return; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const owner = Number(fs.readFileSync(LOCK, 'utf8'));
    if (alive(owner)) throw new Error(`已有 code-mentor-shelf 服務在執行（PID ${owner}）。用 code-mentor-shelf status 查看，或 stop 關閉。`);
    fs.rmSync(LOCK, { force: true });
  }
  throw new Error('無法取得服務鎖，請稍後再試。');
}

// Is the report's page older than what it is made from? Then it is built again before it is shown.
function stale(dir) {
  let page;
  try { page = fs.statSync(path.join(dir, 'index.html')).mtimeMs; } catch { return true; }
  const inputs = [path.join(dir, 'guide.json'), path.join(dir, 'diff.json')];
  try { for (const f of fs.readdirSync(path.join(dir, 'stations'))) inputs.push(path.join(dir, 'stations', f)); } catch { /* no station files */ }
  return viewerStamp() > page || inputs.some((f) => { try { return fs.statSync(f).mtimeMs > page; } catch { return false; } });
}

export function startServer(opts = {}) {
  const cli = opts.cli ?? 'auto', manual = opts.answer === 'off';
  if (!['auto', 'opencode', 'claude', 'codex'].includes(cli)) throw new Error(`--cli 不是有效的 CLI：${cli}`);
  const idle = (opts.idle == null ? 1800 : Number(opts.idle)) * 1000;
  if (!Number.isFinite(idle) || idle < 0 || idle > 2147483647) throw new Error(`--idle 不是有效的秒數：${opts.idle}`);
  const fixed = opts.port != null;
  let port = fixed ? Number(opts.port) : 4280;
  // 0: any free port (the selftest uses it); the real one is read when listening
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port 不是有效的 port：${opts.port}`);
  takeLock();

  const slots = pool(2), reports = new Map(), clients = new Set();
  let idleTimer, stopped = false;
  const qaCss = T('css-qa.css'), qaJs = T('js-qa.js');

  // a report the server knows: its folder, the project root the AI reads from, and its question queue
  function attach(dirArg) {
    const dir = reportDir(dirArg), id = reportId(dir);
    if (reports.has(id)) return reports.get(id);
    const r = { id, dir, root: rootOf(dir) || path.resolve(dir, '../../../..'), queue: null, watcher: null, error: '' };
    const notify = () => { for (const c of clients) if (c.id === id) c.res.write('event: qa\ndata: update\n\n'); };
    try {
      if (manual) {
        fs.mkdirSync(qaDir(dir), { recursive: true });
        r.watcher = fs.watch(qaDir(dir), (_, name) => { if (!name || name === 'answers.jsonl' || name === 'listener.json') notify(); });
      } else r.queue = answerQueue(dir, r.root, cli, notify, slots);
    } catch (e) { r.error = e.message; } // e.g. a manual `qa wait` already owns this report: the page shows why
    r.notify = notify;
    reports.set(id, r);
    const known = readJson(REPORTS, []).filter((d) => d !== dir);
    writeJson(REPORTS, [dir, ...known].slice(0, 200));
    return r;
  }

  function scheduleIdle() {
    clearTimeout(idleTimer);
    if (idle && !clients.size && !stopped) idleTimer = setTimeout(stop, idle);
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(idleTimer);
    for (const r of reports.values()) { r.queue?.stop(); r.watcher?.close(); }
    for (const c of clients) c.res.end();
    server.close();
    server.closeAllConnections?.();
    if (readJson(STATE, {}).pid === process.pid) fs.rmSync(STATE, { force: true });
    try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.rmSync(LOCK, { force: true }); } catch { /* already gone */ }
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }

  function reportPage(r, res) {
    let banner = '';
    if (stale(r.dir)) {
      try { runBuild({ dir: r.dir, draft: true, force: true }, r.root); } catch (e) { banner = `build 失敗（顯示的是上一次成功的版本）：${e.message}`; }
    }
    let html;
    try { html = fs.readFileSync(path.join(r.dir, 'index.html'), 'utf8'); } catch { html = '<!doctype html><meta charset="utf-8"><body></body>'; }
    const bar = banner ? `<div style="position:fixed;top:0;left:0;right:0;z-index:999;background:#b91c1c;color:#fff;padding:8px 16px;font:13px/1.5 monospace;white-space:pre-wrap">${esc(banner)}</div>` : '';
    // the report's own script ran first; js-qa.js uses its functions (h, inl, lsGet, …) from the same global scope
    const add = `${bar}<style>${qaCss}</style><script>var QA_BASE=${JSON.stringify(`/r/${r.id}/`)};\n${qaJs}</script>`;
    const i = html.lastIndexOf('</body>');
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
    res.end(i < 0 ? html + add : html.slice(0, i) + add + html.slice(i));
  }

  function home(res) {
    const list = readJson(REPORTS, []).map((dir) => {
      try {
        const g = JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));
        const project = path.basename(path.resolve(dir, '../../../..'));
        return `<li><a href="/open?dir=${encodeURIComponent(dir)}">${esc(g.title || path.basename(dir))}</a><small>${esc(project)} · ${esc(path.basename(dir))}${reports.has(reportId(dir)) ? ' · 開啟中' : ''}</small></li>`;
      } catch { return ''; }
    }).filter(Boolean);
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><title>code-mentor 書架</title><style>
body{margin:0;background:#09090b;color:#e4e4e7;font:15px/1.6 system-ui,sans-serif}main{max-width:820px;margin:48px auto;padding:0 24px}
h1{font-size:22px;margin:0 0 4px}p{color:#a1a1aa;margin:0 0 24px}ul{list-style:none;padding:0;margin:0}li{padding:12px 0;border-top:1px solid #27272a}
a{color:#93c5fd;text-decoration:none;font-weight:600}a:hover{text-decoration:underline}small{display:block;color:#71717a}</style>
<main><h1>code-mentor 書架</h1><p>${esc(VERSION)} · 用 <code>code-mentor-shelf open &lt;報告資料夾&gt;</code> 加入報告</p>
<ul>${list.join('') || '<li>還沒有報告。</li>'}</ul></main></html>`);
  }

  const server = http.createServer((req, res) => {
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return sendJson(res, 403, { error: '只接受本機 Host' });
    let url, query;
    try { const u = new URL(req.url || '/', 'http://x'); url = decodeURIComponent(u.pathname); query = u.searchParams; } catch { return sendJson(res, 400, { error: '無效的 URL' }); }

    if (url === '/' && req.method === 'GET') return home(res);
    if (url === '/api/shelf' && req.method === 'GET') {
      return sendJson(res, 200, { pid: process.pid, port, version: VERSION, cli, answer: manual ? 'off' : 'auto', idle: idle / 1000,
        reports: [...reports.values()].map((r) => ({ id: r.id, dir: r.dir, url: `/r/${r.id}/`, pages: [...clients].filter((c) => c.id === r.id).length, error: r.error })) });
    }
    if (url === '/api/open' && req.method === 'POST') return postJson(req, res, (body) => { const r = attach(body.dir); return { id: r.id, url: `/r/${r.id}/`, error: r.error }; });
    if (url === '/api/stop' && req.method === 'POST') return postJson(req, res, () => { setImmediate(stop); return { stopping: true }; });
    // from the home page: a link cannot POST, so /open?dir= registers and redirects (same report folder rule)
    if (url === '/open' && req.method === 'GET') {
      try { const r = attach(query.get('dir') || ''); res.writeHead(302, { Location: `/r/${r.id}/` }); return res.end(); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    }

    const m = /^\/r\/([0-9a-f]{10})(\/.*)$/.exec(url);
    const r = m && reports.get(m[1]);
    if (!r) { res.writeHead(404); return res.end('not found：這份報告還沒在服務中開啟，請執行 code-mentor-shelf open <報告資料夾>'); }
    const sub = m[2];
    if (sub === '/__events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      const c = { id: r.id, res };
      clients.add(c);
      clearTimeout(idleTimer);
      res.on('close', () => { clients.delete(c); scheduleIdle(); });
      return;
    }
    if (sub === '/api/qa' && req.method === 'GET') return sendJson(res, 200, { ...(r.queue?.snapshot() ?? qaState(r.dir)), ...(r.error ? { error: r.error } : {}), workDir: r.dir });
    if ((sub === '/api/ask' || sub === '/api/retry') && req.method === 'POST') {
      return postJson(req, res, (body) => {
        if (r.error) throw Object.assign(new Error(r.error), { status: 503 });
        if (sub === '/api/retry') {
          if (!r.queue) throw new Error('手動模式無法重試自動回答');
          return r.queue.retry(body.id);
        }
        const q = ask(r.dir, body);
        if (r.queue) r.queue.enqueue(q); else r.notify();
        return q;
      });
    }
    if ((sub === '/' || sub === '/index.html') && req.method === 'GET') return reportPage(r, res);
    // other files of the report (diagrams/*.svg); never outside its folder, never its qa/ history
    let file;
    try {
      const requested = path.resolve(r.dir, '.' + sub);
      file = fs.realpathSync(requested);
      const relative = path.relative(fs.realpathSync(r.dir), file);
      if (!requested.startsWith(r.dir + path.sep) || path.isAbsolute(relative) || relative.startsWith('..' + path.sep)
          || /(?:^|[/\\])qa[/\\]/i.test(relative) || !fs.statSync(file).isFile()) throw new Error('not found');
    } catch { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && !fixed && port < 4280 + 20) { server.listen(++port, '127.0.0.1'); return; }
    console.error(`錯誤：無法開啟 port ${port}（${e.code || e.message}）`);
    process.exitCode = 1;
    stop();
  });
  server.on('listening', () => {
    port = server.address().port;
    writeJson(STATE, { pid: process.pid, port, version: VERSION, started: new Date().toISOString() });
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    scheduleIdle(); // nobody opens a page: the server still stops
    console.log(`code-mentor-shelf：http://127.0.0.1:${port}/（PID ${process.pid}，${VERSION}）`);
  });
  server.listen(port, '127.0.0.1'); // localhost only: reports contain source code
}
