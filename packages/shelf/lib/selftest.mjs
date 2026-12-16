// code-mentor-shelf selftest: the report folder rule, report ids, and "only one server". Runs against a temporary
// CODE_MENTOR_HOME, so it never touches the real server record.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-shelf-'));
process.env.CODE_MENTOR_HOME = path.join(tmp, 'home');
const { reportDir, reportId, STATE } = await import('./home.mjs');

// a report folder: <project>/.code-mentor/output/docs/<name>/ with guide.json and diff.json
const rep = path.join(tmp, 'proj', '.code-mentor', 'output', 'docs', 'feature-x-abc123');
fs.mkdirSync(rep, { recursive: true });
fs.mkdirSync(path.join(tmp, 'proj', '.git'));
fs.writeFileSync(path.join(rep, 'guide.json'), JSON.stringify({ title: 'T', scenarios: [] }));
fs.writeFileSync(path.join(rep, 'diff.json'), JSON.stringify({ files: [], source: { mode: 'diff' } }));
assert.equal(reportDir(rep), rep, 'a report folder is accepted');
assert.throws(() => reportDir(path.join(tmp, 'proj')), /不是 code-mentor 報告資料夾/, 'a project folder is not a report');
fs.rmSync(path.join(rep, 'diff.json'));
assert.throws(() => reportDir(rep), /不是/, 'a report without diff.json is rejected');
fs.writeFileSync(path.join(rep, 'diff.json'), JSON.stringify({ files: [], source: { mode: 'diff' } }));
assert.match(reportId(rep), /^[0-9a-f]{10}$/, 'report id is 10 hex characters');
assert.equal(reportId(rep), reportId(path.resolve(rep)), 'the same folder keeps its id');
if (process.platform === 'win32') assert.equal(reportId(rep.toUpperCase()), reportId(rep), 'Windows: case does not change the id');

// only one server: a second `serve` refuses while the first holds the lock
const bin = fileURLToPath(new URL('../bin/shelf.mjs', import.meta.url));
const run = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [bin, ...args], { env: process.env, windowsHide: true });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => resolve({ code, out }));
  return p;
});
const first = spawn(process.execPath, [bin, 'serve', '--port', '0', '--answer', 'off', '--idle', '20'], { env: process.env, windowsHide: true, stdio: 'ignore' });
try {
  for (let i = 0; i < 50 && !fs.existsSync(STATE); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(fs.existsSync(STATE), 'the server records itself in shelf.json');
  const second = await run(['serve', '--port', '0', '--answer', 'off']);
  assert.notEqual(second.code, 0, 'a second server does not start');
  assert.match(second.out, /已有 code-mentor-shelf 服務在執行/, 'and says why');
  const { port } = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const opened = await (await fetch(`http://127.0.0.1:${port}/api/open`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: rep }) })).json();
  assert.equal(opened.url, `/r/${reportId(rep)}/`, 'open registers the report under its id');
  const bad = await fetch(`http://127.0.0.1:${port}/api/open`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: tmp }) });
  assert.equal(bad.status, 400, 'a folder that is not a report is refused');
  assert.equal((await fetch(`http://127.0.0.1:${port}/r/0000000000/`)).status, 404, 'an unknown report id is 404');
  assert.equal((await fetch(`http://127.0.0.1:${port}${opened.url}qa/questions.jsonl`)).status, 404, 'qa/ history is never served as a file');
  const stop = await run(['stop']);
  assert.match(stop.out, /已停止服務/, 'stop ends the server');
  assert.ok(!fs.existsSync(STATE), 'and removes shelf.json');
} finally {
  if (first.exitCode == null) first.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('shelf selftest ok');
