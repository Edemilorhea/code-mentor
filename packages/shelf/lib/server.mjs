// The one reading server: every report the user opens is served from here, at /r/<id>/, with its own 頁內問答.
// There is never a second one: the server holds ~/.code-mentor/shelf.lock while it runs, and `open` reuses it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { baseCss, rewrapHtml, runBuild, rootOf, viewerStamp } from '@edemilorhea/code-mentor/api';
import { ask, purge, qaDir, state as qaState, unarchive } from './qa.mjs';
import { answerQueue, archiveThread, pool } from './answer-queue.mjs';
import { HOME, LOCK, STATE, VERSION, alive, readJson, reportDir, reportId, writeJson } from './home.mjs';
import { openLibrary } from './library.mjs';

const T = (name) => fs.readFileSync(new URL(`../templates/${name}`, import.meta.url), 'utf8');
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.css': 'text/css' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// 書架 button first in the report's top-left icon row (.dg-fab: side bar, theme). Same look, the name on hover.
const SHELF_NAV = `<script>(function(){var f=document.querySelector('.dg-fab');if(!f)return;var b=document.createElement('button');
b.type='button';b.title='回書架';b.setAttribute('aria-label','回書架');
b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M8 19V5M12 19l3-14M17 19V9M20 19V9M3 19h18"/></svg>';
b.addEventListener('click',function(){location.href='/'});f.insertBefore(b,f.firstChild)})()</script>`;
// a page that holds no other event stream: one to the server, so it does not stop while the page is open
const KEEP_ALIVE = `<script>new EventSource('/__events')</script>`;
const sendJson = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };

// POST, PATCH and DELETE: same-origin JSON only, so another site open in the browser cannot change the shelf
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
  let lib;
  try { lib = openLibrary(); } catch (e) { fs.rmSync(LOCK, { force: true }); throw e; }
  lib.scan(true);
  // automatic versions need time to pass (content unchanged for 2 minutes), not a visit to the home page
  const scanTimer = setInterval(() => { try { lib.scan(); } catch (e) { console.error(`掃描失敗：${e.message}`); } }, 60000);
  scanTimer.unref();

  const slots = pool(2), reports = new Map(), clients = new Set();
  let idleTimer, stopped = false;
  const qaCss = T('css-qa.css'), qaJs = T('js-qa.js'), homeHtml = T('home.html');

  // a report the server answers questions for: its folder, the project root the AI reads from, its question queue.
  // Opening a report also puts its project on the shelf, unless a folder the user added already covers it.
  function attach(dirArg) {
    const dir = reportDir(dirArg), id = reportId(dir);
    if (reports.has(id)) return reports.get(id);
    const projectRoot = path.resolve(dir, '../../../..');
    if (!lib.covered(projectRoot)) lib.addFolder(projectRoot, 'open', 0);
    if (!lib.report(id)) lib.scan(true);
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
    return r;
  }
  // a report found by the scan is opened by its id alone, also after the server restarted
  function known(id) {
    const cur = reports.get(id);
    if (cur) {
      if (fs.existsSync(path.join(cur.dir, 'guide.json'))) return cur;
      // the folder went away while the server ran: stop its questions, the saved versions take over
      cur.queue?.stop(); cur.watcher?.close();
      reports.delete(id);
      return null;
    }
    const row = lib.report(id);
    return row && fs.existsSync(path.join(row.dir, 'guide.json')) ? attach(row.dir) : null;
  }

  // An open page holds one event stream; while any is open the server does not stop. id: the report whose 問答
  // events it gets, null for the home page and pages without 問答.
  function listen(req, res, id) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': ok\n\n');
    const c = { id, res };
    clients.add(c);
    clearTimeout(idleTimer);
    res.on('close', () => { clients.delete(c); scheduleIdle(); });
  }
  function scheduleIdle() {
    clearTimeout(idleTimer);
    if (idle && !clients.size && !stopped) idleTimer = setTimeout(stop, idle);
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(idleTimer);
    clearInterval(scanTimer);
    for (const r of reports.values()) { r.queue?.stop(); r.watcher?.close(); }
    try { lib.close(); } catch { /* already closed */ }
    for (const c of clients) c.res.end();
    server.close();
    server.closeAllConnections?.();
    if (readJson(STATE, {}).pid === process.pid) fs.rmSync(STATE, { force: true });
    try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.rmSync(LOCK, { force: true }); } catch { /* already gone */ }
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }

  // Insert before </body>: an optional bar at the top, and the 問答 script when questions can be asked.
  function inject(html, { bar = '', tone = 'risk', qa = null }) {
    // a pill floating over the empty band above the title, so it never covers the report's side bar or toolbar
    const top = bar ? `<div class="shelf-bar ${tone}">${bar}</div><style>.shelf-bar{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:60;max-width:min(760px,calc(100vw - 32px));padding:5px 14px;border-radius:99px;font:500 12.5px/1.5 var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 10px rgba(0,0,0,.25)}
.shelf-bar.risk{background:var(--risk);color:#fff;white-space:normal;border-radius:10px}.shelf-bar.ver{background:var(--decide-soft);color:var(--decide);border:1px solid color-mix(in srgb,var(--decide) 35%,transparent)}.shelf-bar a{color:inherit}</style>` : '';
    // the report's own script ran first; js-qa.js uses its functions (h, inl, lsGet, …) from the same global scope.
    // Every shelf page gets the 書架 button and keeps the server alive: js-qa.js holds the report's event stream,
    // a page without 問答 (a saved version whose folder is gone) holds the shelf-wide one.
    const add = SHELF_NAV + (qa ? `<style>${qaCss}</style><script>var QA_BASE=${JSON.stringify(qa)};\n${qaJs}</script>` : KEEP_ALIVE);
    const b = html.indexOf('<body'), open = b < 0 ? -1 : html.indexOf('>', b);
    if (open >= 0) html = html.slice(0, open + 1) + top + html.slice(open + 1);
    const i = html.lastIndexOf('</body>');
    return i < 0 ? html + add : html.slice(0, i) + add + html.slice(i);
  }
  function sendHtml(res, html) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
    res.end(html);
  }

  function reportPage(r, res) {
    let bar = '';
    if (stale(r.dir)) {
      try { runBuild({ dir: r.dir, draft: true, force: true }, r.root); } catch (e) { bar = `build 失敗（顯示的是上一次成功的版本）：${esc(e.message)}`; }
    }
    let html;
    try { html = fs.readFileSync(path.join(r.dir, 'index.html'), 'utf8'); } catch { html = '<!doctype html><meta charset="utf-8"><body></body>'; }
    lib.opened(r.id);
    sendHtml(res, inject(html, { bar, qa: `/r/${r.id}/` }));
  }

  // A saved version: its content as saved, shown with today's viewer (rewrapHtml keeps the saved data, swaps only the
  // style and script), so a version gets every reader feature added since. ?orig shows the page exactly as saved, in
  // case today's viewer cannot show an old version. 問答 only while the folder is still there (the AI reads the
  // current code, so the bar says so).
  function versionPage(id, no, res, orig) {
    const v = lib.versionPage(id, no), live = !!known(id), base = `/r/${id}/v/${v.no}/`;
    const page = orig ? null : rewrapHtml(v.html);
    const when = new Date(v.created_at).toLocaleString('zh-TW', { hour12: false });
    const bar = `書架保存的版本：第 ${v.no} 版${v.final ? `・完成版${v.label ? `：${esc(v.label)}` : ''}` : v.label ? `・${esc(v.label)}` : ''}・${esc(when)}${v.checked ? '' : '・草稿'}`
      + (live ? `　<a href="/r/${id}/">看目前的報告</a>・問答讀的是目前的程式碼` : '・報告資料夾已不在，問答關閉')
      + (page ? `・<a href="${base}?orig">看保存當時的樣子</a>` : orig ? `・<a href="${base}">用目前的介面看</a>` : '');
    lib.opened(id);
    sendHtml(res, inject(page || v.html, { bar, tone: 'ver', qa: live ? `/r/${id}/` : null }));
  }

  function home(res) {
    lib.scan();
    // the report's colour tokens, so the shelf and the reports look the same in dark and light
    sendHtml(res, homeHtml.replace('/*BASE*/', () => baseCss()).replace('<!--VERSION-->', esc(VERSION)));
  }

  const server = http.createServer((req, res) => {
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return sendJson(res, 403, { error: '只接受本機 Host' });
    let url, orig = false;
    try { const u = new URL(req.url || '/', 'http://x'); url = decodeURIComponent(u.pathname); orig = u.searchParams.has('orig'); } catch { return sendJson(res, 400, { error: '無效的 URL' }); }

    if (url === '/' && req.method === 'GET') return home(res);
    if (url === '/__events' && req.method === 'GET') return listen(req, res, null);
    if (url === '/api/shelf' && req.method === 'GET') {
      return sendJson(res, 200, { pid: process.pid, port, version: VERSION, cli, answer: manual ? 'off' : 'auto', idle: idle / 1000,
        reports: [...reports.values()].map((r) => ({ id: r.id, dir: r.dir, url: `/r/${r.id}/`, pages: [...clients].filter((c) => c.id === r.id).length, error: r.error })) });
    }
    if (url === '/api/open' && req.method === 'POST') return postJson(req, res, (body) => { const r = attach(body.dir); return { id: r.id, url: `/r/${r.id}/`, error: r.error }; });
    if (url === '/api/library' && req.method === 'GET') { lib.scan(); return sendJson(res, 200, lib.list()); }
    if (url === '/api/folders' && req.method === 'POST') {
      return postJson(req, res, (body) => {
        const f = lib.addFolder(body.path, 'home', body.depth ?? 2);
        lib.scan(true);
        const l = lib.list(), projects = l.projects.filter((p) => p.folder_id === f.id && !p.missing_since);
        return { folder: f, projects: projects.length, reports: l.reports.filter((r) => projects.some((p) => p.id === r.project_id)).length };
      });
    }
    const fm = /^\/api\/folders\/(\d+)$/.exec(url);
    if (fm && req.method === 'DELETE') return postJson(req, res, () => { lib.removeFolder(fm[1]); return { removed: true }; });
    if (fm && req.method === 'PATCH') return postJson(req, res, (body) => { lib.setDepth(fm[1], body.depth); lib.scan(true); return { depth: Number(body.depth) }; });
    if (url === '/api/stop' && req.method === 'POST') return postJson(req, res, () => { setImmediate(stop); return { stopping: true }; });

    const m = /^\/r\/([0-9a-f]{10})(\/.*)$/.exec(url);
    if (!m) { res.writeHead(404); return res.end('not found'); }
    const id = m[1], sub = m[2];
    if (!lib.report(id) && !reports.has(id)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('書架上沒有這份報告。在書架首頁加入它所在的資料夾，或執行 code-mentor-shelf open <報告資料夾>'); }

    // versions: listed, saved, marked final, opened. They work whether or not the folder still exists.
    if (sub === '/versions' && req.method === 'GET') return sendJson(res, 200, { versions: lib.versions(id) });
    if (sub === '/versions' && req.method === 'POST') return postJson(req, res, () => lib.saveVersion(id, 'manual'));
    const vm = /^\/versions\/(\d+)$/.exec(sub);
    if (vm && req.method === 'PATCH') return postJson(req, res, (body) => { lib.updateVersion(id, vm[1], body); return { ok: true }; });
    if (vm && req.method === 'DELETE') return postJson(req, res, () => { lib.deleteVersion(id, vm[1]); return { ok: true }; });
    const pm = /^\/v\/(\d+)(\/.*)$/.exec(sub);
    if (pm && req.method === 'GET') {
      try {
        if (pm[2] === '/' || pm[2] === '/index.html') return versionPage(id, pm[1], res, orig);
        const data = lib.versionFile(id, pm[1], pm[2].slice(1));
        if (!data) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(pm[2]).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        return res.end(data);
      } catch (e) { res.writeHead(e.status || 500, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(e.message); }
    }

    const r = known(id);
    if (!r) {
      // the folder is gone: the final version, otherwise the newest one
      const no = lib.fallback(id);
      if ((sub === '/' || sub === '/index.html') && no != null) { res.writeHead(302, { Location: `/r/${id}/v/${no}/` }); return res.end(); }
      res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(`找不到報告資料夾，書架上也沒有這份報告的保存版本：${lib.report(id)?.dir ?? ''}`);
    }
    if (sub === '/__events' && req.method === 'GET') return listen(req, res, r.id);
    if (sub === '/api/qa' && req.method === 'GET') {
      let s;
      // e.g. a broken archived.json: show why and no history, never crash the server
      try { s = r.queue?.snapshot() ?? qaState(r.dir); }
      catch (e) { s = { questions: [], answers: [], progress: {}, mode: r.queue ? 'serve' : 'manual', listening: false, error: e.message }; }
      return sendJson(res, 200, { ...s, ...(r.error ? { error: r.error } : {}), workDir: r.dir });
    }
    if (['/api/archive', '/api/unarchive', '/api/purge'].includes(sub) && req.method === 'POST') {
      return postJson(req, res, ({ thread }) => {
        if (r.error) throw Object.assign(new Error(r.error), { status: 503 });
        const done = sub === '/api/unarchive' ? unarchive(r.dir, thread)
          : sub === '/api/purge' ? purge(r.dir, thread)
          : r.queue ? r.queue.archive(thread) : archiveThread(r.dir, r.root, thread);
        r.notify();
        return done;
      });
    }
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
