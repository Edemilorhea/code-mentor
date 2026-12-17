#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workDir } from '@edemilorhea/code-mentor/api';
import { HOME, LOG, STATE, VERSION, alive, readJson, reportDir } from '../lib/home.mjs';
import { wait as qaWait, answer as qaAnswer } from '../lib/qa.mjs';

const USAGE = `code-mentor-shelf — code-mentor 報告的本機閱讀服務：一台服務開所有報告，並在頁面上直接問 AI

用法：
  code-mentor-shelf start [--cli auto|opencode|claude|codex] [--answer off] [--idle <秒>] [--port <n>]
      只啟動服務（在背景執行，不開瀏覽器），印出書架首頁網址。服務已在執行就直接印網址。
  code-mentor-shelf open [<報告資料夾>] [--no-browser] [--cli auto|opencode|claude|codex] [--answer off] [--idle <秒>] [--port <n>]
      開一份報告。服務已在執行就直接用它，沒有才啟動（整台電腦只有一個）。
      報告資料夾省略時，用目前專案最近一次 collect 的那一份。--cli、--answer、--idle、--port 只在啟動服務時有用。
  code-mentor-shelf status        服務是否在執行、網址、開著哪些報告
  code-mentor-shelf stop          關閉服務
  code-mentor-shelf qa wait [--dir <報告資料夾>] [--timeout <秒>]     （--answer off 時由 AI 手動接答：收到問題就結束）
  code-mentor-shelf qa answer --id <問題 id> --file <回答.md> [--dir <報告資料夾>]
  code-mentor-shelf setup [--project]   安裝 OpenCode 的唯讀問答 agent code-mentor-qa
  code-mentor-shelf help

背景答題：收到問題才呼叫 AI（auto 依序找 OpenCode、Claude Code、Codex），只讀程式，不修改任何檔案。
問題和相關程式碼片段會送到該 AI 的模型服務，可能產生費用。
服務只聽 127.0.0.1；所有頁面關閉 30 分鐘後自動停止（--idle 調整）。`;

const BOOL = new Set(['no-browser', 'project']);
function parseArgs(argv) {
  const pos = [], opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (BOOL.has(k)) opts[k] = true;
    else { if (i + 1 >= argv.length) throw new Error(`--${k} 需要參數`); opts[k] = argv[++i]; }
  }
  return { pos, opts };
}

async function request(port, url, body) {
  const r = await fetch(`http://127.0.0.1:${port}${url}`, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(3000),
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || r.statusText);
  return json;
}

// The running server, confirmed by asking it: the recorded PID alive is not enough (the PID may be reused).
async function running() {
  const s = readJson(STATE, null);
  if (!s || !alive(s.pid)) return null;
  try { const info = await request(s.port, '/api/shelf'); return info.pid === s.pid ? info : null; } catch { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function start(opts) {
  fs.mkdirSync(HOME, { recursive: true });
  // node:sqlite prints an ExperimentalWarning on Node 22; it means nothing to the user, the log stays readable without it
  const args = ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./shelf.mjs', import.meta.url)), 'serve'];
  for (const k of ['cli', 'answer', 'idle', 'port']) if (opts[k] != null) args.push(`--${k}`, String(opts[k]));
  const log = fs.openSync(LOG, 'a');
  // detached with no console: the server outlives this command and the AI session that ran it
  const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log], windowsHide: true });
  child.unref();
  fs.closeSync(log);
  for (let i = 0; i < 50; i++) { // up to 10 s
    await sleep(200);
    const s = await running();
    if (s) return s;
    if (child.exitCode != null) break;
  }
  throw new Error(`服務沒有啟動，請看紀錄：${LOG}`);
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}

// The running server, or a new one started in the background. Shared by `start` and `open`, so both reuse it.
async function ensure(opts) {
  let s = await running();
  if (s && s.version !== VERSION) {
    console.log(`注意：執行中的服務是 ${s.version}，目前安裝的是 ${VERSION}。要用新版請先 code-mentor-shelf stop 再開。`);
  }
  const started = !s;
  if (!s) s = await start(opts);
  else if (['cli', 'answer', 'idle', 'port'].some((k) => opts[k] != null)) console.log('服務已在執行，--cli／--answer／--idle／--port 沒有作用；要改請先 stop。');
  return { s, started };
}

// only the server: no report, no browser
async function startOnly(opts) {
  const { s, started } = await ensure(opts);
  console.log(`${started ? '已啟動服務' : '服務已在執行'}：http://127.0.0.1:${s.port}/（PID ${s.pid}）`);
}

async function open(pos, opts) {
  const dir = reportDir(pos[0] ? path.resolve(pos[0]) : workDir(process.cwd()));
  const { s, started } = await ensure(opts);
  const r = await request(s.port, '/api/open', { dir });
  const url = `http://127.0.0.1:${s.port}${r.url}`;
  console.log(`${started ? '已啟動服務並開啟' : '已用執行中的服務開啟'}：${url}`);
  if (r.error) console.log(`問答無法使用：${r.error}`);
  if (!opts['no-browser']) openBrowser(url);
}

async function status() {
  const s = await running();
  if (!s) { console.log('沒有服務在執行。'); return; }
  console.log(`服務：http://127.0.0.1:${s.port}/　PID ${s.pid}　${s.version}　答題 ${s.answer === 'off' ? '手動' : s.cli}　閒置 ${s.idle} 秒後停止`);
  if (!s.reports.length) console.log('還沒開任何報告。');
  for (const r of s.reports) console.log(`- ${r.dir}\n  http://127.0.0.1:${s.port}${r.url}　開著的頁面 ${r.pages}${r.error ? `　問答無法使用：${r.error}` : ''}`);
}

async function stop() {
  const s = await running();
  if (!s) { console.log('沒有服務在執行。'); return; }
  await request(s.port, '/api/stop', {});
  for (let i = 0; i < 25 && alive(s.pid); i++) await sleep(200);
  console.log(alive(s.pid) ? `已要求停止，PID ${s.pid} 仍在結束中。` : `已停止服務（PID ${s.pid}）。`);
}

// OpenCode has no flag for "read-only this time": the answer runs as this agent, which may only read, glob and grep.
// Claude Code and Codex get the same limit from CLI flags, so they need nothing installed.
function setup(opts) {
  const src = fileURLToPath(new URL('../agent/code-mentor-qa.md', import.meta.url));
  const dest = opts.project ? path.resolve('.opencode/agent/code-mentor-qa.md') : path.join(os.homedir(), '.config/opencode/agent/code-mentor-qa.md');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`${dest}\n完成。OpenCode 會自動讀到新的 agent；Claude Code、Codex 不需要安裝。`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, opts } = parseArgs(rest);
  switch (cmd) {
    case 'start': return startOnly(opts);
    case 'open': return open(pos, opts);
    case 'status': return status();
    case 'stop': return stop();
    case 'serve': { const { startServer } = await import('../lib/server.mjs'); return startServer(opts); } // started by open
    case 'qa': {
      const work = workDir(process.cwd(), opts.dir);
      if (pos[0] === 'wait') { const r = await qaWait(work, opts.timeout); console.log(r.text); return; }
      if (pos[0] === 'answer') {
        if (!opts.id || !opts.file) throw new Error('用法：code-mentor-shelf qa answer --id <問題 id> --file <回答.md> [--dir <報告資料夾>]');
        console.log(qaAnswer(work, opts.id, fs.readFileSync(opts.file, 'utf8')).text);
        return;
      }
      throw new Error('用法：code-mentor-shelf qa wait [--dir <dir>] [--timeout <秒>] | qa answer --id <id> --file <回答.md> [--dir <dir>]');
    }
    case 'setup': return setup(opts);
    case undefined: case 'help': case '--help': case '-h': console.log(USAGE); return;
    default: console.error(`未知指令：${cmd}\n\n${USAGE}`); process.exitCode = 1;
  }
}

try { await main(); } catch (e) {
  console.error('錯誤：' + e.message);
  process.exitCode = 1;
}
