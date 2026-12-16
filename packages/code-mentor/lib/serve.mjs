import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { runBuild } from './run.mjs';
import { workDir } from './collect.mjs';
import { ask, qaDir, state as qaState } from './qa.mjs';
import { answerQueue } from './answer-queue.mjs';

const sendJson = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };

// live reload over SSE; keeps the scroll position across reloads (the report renders lazily, so retry for ~2s)
const LIVE = `<script>(function(){var k='cm.scroll',y=sessionStorage.getItem(k);
if(y!=null){sessionStorage.removeItem(k);y=+y;var n=0,t=setInterval(function(){window.scrollTo(0,y);if(++n>20||Math.abs(window.scrollY-y)<2)clearInterval(t)},100)}
var events=new EventSource('/__events'),qa=function(){window.dispatchEvent(new Event('cm-qa'))};
events.addEventListener('qa',qa);events.onopen=qa;
events.onmessage=function(){sessionStorage.setItem(k,String(window.scrollY));location.reload()}})()</script>`;

function postJson(req, res, handle) {
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if ((origin !== undefined && origin !== `http://${req.headers.host}`) || (site && site !== 'same-origin')) {
    return sendJson(res, 403, { error: '只接受同來源請求' });
  }
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type'] || '')) {
    return sendJson(res, 415, { error: '只接受 UTF-8 application/json' });
  }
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
    try { sendJson(res, 200, handle(body)); }
    catch (e) { sendJson(res, e.status || 400, { error: e.message }); }
  });
}

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };

export function serve(opts, cwd) {
  // resolved once: a later collect on another branch moves .code-mentor/current but must not redirect this server
  const work = path.resolve(workDir(cwd, opts.dir));
  const out = opts.out ? path.resolve(cwd, opts.out) : work;
  if (!fs.existsSync(path.join(work, 'guide.json'))) throw new Error(`找不到 ${path.join(work, 'guide.json')}，先跑 code-mentor collect`);
  const fixed = opts.port != null;
  let port = fixed ? Number(opts.port) : 4173;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`--port 不是有效的 port：${opts.port}`);
  const idle = opts.idle == null ? 0 : Number(opts.idle) * 1000;
  if (!Number.isFinite(idle) || idle < 0 || idle > 2147483647) throw new Error(`--idle 不是有效的秒數：${opts.idle}`);
  const cli = opts.cli ?? 'auto';
  if (opts.answer != null && opts.answer !== 'off') throw new Error('停用自動答題請使用 --answer off');
  if (!['auto', 'opencode', 'claude', 'codex'].includes(cli)) throw new Error(`--cli 不是有效的 CLI：${cli}`);
  const clients = new Set(), watchers = [];
  let err = '', timer, idleTimer, queue, stopped = false;
  const notify = () => { for (const c of clients) c.write('event: qa\ndata: update\n\n'); };
  function scheduleIdle() {
    clearTimeout(idleTimer);
    if (idle && !clients.size && !stopped) idleTimer = setTimeout(stop, idle);
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    clearTimeout(idleTimer);
    for (const watcher of watchers) watcher.close();
    for (const c of clients) c.end();
    server.close();
    server.closeAllConnections?.();
    queue?.stop();
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
  }

  function rebuild() {
    try {
      // force: a guide being written is usually incomplete; check results go to the terminal, not a blocking error
      const r = runBuild({ dir: work, out, draft: true, force: true }, cwd);
      err = '';
      const warn = r.text.split('\n').find((l) => /錯誤|警告/.test(l));
      console.log(`[${new Date().toLocaleTimeString()}] 已重新 build${warn ? '　' + warn.trim() : ''}`);
    } catch (e) {
      err = e.message; // e.g. guide.json saved mid-write with invalid JSON; keep serving the last good report
      console.error(`[${new Date().toLocaleTimeString()}] build 失敗：${err}`);
    }
    for (const c of clients) c.write('data: reload\n\n');
  }

  rebuild();
  // guide.json and the station files (stations/<id>.json) feed the report; index.html and guide.md are outputs
  const onChange = (_ev, name) => {
    if (name && name !== 'guide.json' && !String(name).endsWith('.json')) return;
    clearTimeout(timer);
    timer = setTimeout(rebuild, 200);
  };
  const sdir = path.join(work, 'stations');
  let watchingStations = false;
  const watchStations = () => { if (!watchingStations && fs.existsSync(sdir)) { watchingStations = true; watchers.push(fs.watch(sdir, onChange)); } };
  watchStations();
  // the stations folder may be created after serve started (the first writer creates it)
  watchers.push(fs.watch(work, (ev, name) => { if (name === 'stations') { watchStations(); onChange(ev, 'x.json'); } else if (name === 'guide.json') onChange(ev, name); }));

  const server = http.createServer((req, res) => {
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return sendJson(res, 403, { error: '只接受本機 Host' });
    let url;
    try { url = decodeURIComponent((req.url || '/').split('?')[0]); }
    catch { return sendJson(res, 400, { error: '無效的 URL' }); }
    if (url === '/__events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      clearTimeout(idleTimer);
      res.on('close', () => { clients.delete(res); scheduleIdle(); });
      return;
    }
    if (url === '/api/qa' && req.method === 'GET') {
      return sendJson(res, 200, { ...(queue?.snapshot() ?? qaState(work)), workDir: work, idle: idle / 1000 });
    }
    if ((url === '/api/ask' || url === '/api/retry') && req.method === 'POST') {
      return postJson(req, res, (body) => {
        if (url === '/api/retry') {
          if (!queue) throw new Error('手動模式無法重試自動回答');
          return queue.retry(body.id);
        }
        const q = ask(work, body);
        if (queue) queue.enqueue(q);
        else notify();
        return q;
      });
      return;
    }
    if (url === '/' || url === '/index.html') {
      let html;
      try { html = fs.readFileSync(path.join(out, 'index.html'), 'utf8'); } catch { html = '<!doctype html><meta charset="utf-8"><body></body>'; }
      const banner = err ? `<div style="position:fixed;top:0;left:0;right:0;z-index:999;background:#b91c1c;color:#fff;padding:8px 16px;font:13px/1.5 monospace;white-space:pre-wrap">build 失敗（顯示的是上一次成功的版本）：${esc(err)}</div>` : '';
      const i = html.lastIndexOf('</body>');
      html = i < 0 ? html + banner + LIVE : html.slice(0, i) + banner + LIVE + html.slice(i);
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    // other files under out/ (e.g. diagrams/*.svg); never outside it
    let file;
    try {
      const requested = path.resolve(out, '.' + url);
      file = fs.realpathSync(requested);
      const relative = path.relative(fs.realpathSync(out), file);
      if (!requested.startsWith(out + path.sep) || path.isAbsolute(relative) || relative.startsWith('..' + path.sep)
          || [url, relative].some((s) => /(?:^|[/\\])qa[/\\]/i.test(s)) || !fs.statSync(file).isFile()) {
        throw new Error('not found');
      }
    } catch { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && !fixed && port < 4173 + 20) { server.listen(++port, '127.0.0.1'); return; }
    console.error(`錯誤：無法開啟 port ${port}（${e.code || e.message}）`);
    process.exitCode = 1;
    stop();
  });
  server.on('listening', () => {
    try {
      if (opts.answer === 'off') {
        fs.mkdirSync(qaDir(work), { recursive: true });
        watchers.push(fs.watch(qaDir(work), (_, name) => {
          if (!name || name === 'answers.jsonl' || name === 'listener.json') notify();
        }));
      } else queue = answerQueue(work, cwd, cli, notify);
    } catch (e) {
      console.error(`無法啟動問答：${e.message}`);
      process.exitCode = 1;
      stop();
      return;
    }
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    scheduleIdle();
    console.log(`code-mentor serve：http://127.0.0.1:${port}/\n監看 ${path.join(work, 'guide.json')} 與 stations/，存檔就自動更新；Ctrl+C 停止`);
  });
  server.listen(port, '127.0.0.1'); // localhost only: the report contains source code
}
