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

// ---- the library (shelf.db) with a fake clock, check and build: no real report needed ----
{
  const { openLibrary, KEEP_AUTO, STABLE_MS } = await import('./library.mjs');
  const { REPORTS } = await import('./home.mjs');
  const area = path.join(tmp, 'area'), rpt = (proj, name) => path.join(area, proj, '.code-mentor', 'output', 'docs', name);
  const mk = (dir, title) => {
    fs.mkdirSync(path.join(dir, 'diagrams'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title, depth: '導讀' }));
    fs.writeFileSync(path.join(dir, 'diff.json'), JSON.stringify({ source: { mode: 'branch', head: `feature/${title}` }, files: [] }));
    fs.writeFileSync(path.join(dir, 'diagrams', 'p1.svg'), '<svg/>');
  };
  const a = rpt('A', 'a-111111'), b = rpt(path.join('grp', 'B'), 'b-222222'), deep = rpt(path.join('x', 'y', 'C'), 'c-333333');
  mk(a, 'A'); mk(b, 'B'); mk(deep, 'C');
  fs.mkdirSync(path.join(area, 'node_modules', 'D', '.code-mentor', 'output', 'docs', 'd-1'), { recursive: true });
  // an old shelf-reports.json is imported once
  fs.mkdirSync(path.dirname(REPORTS), { recursive: true });
  fs.writeFileSync(REPORTS, JSON.stringify([a]));
  let t = 1_000_000, ok = true, builds = 0;
  const file = path.join(tmp, 'lib.db');
  let lib = openLibrary(file, { now: () => t, check: () => ok, build: () => { builds++; return Buffer.from('<html><body>page</body></html>'); } });
  assert.equal(lib.list().folders.length, 1, 'shelf-reports.json: its project becomes a folder');
  assert.ok(fs.existsSync(`${REPORTS}.imported`) && !fs.existsSync(REPORTS), 'and the old file is kept as .imported');
  assert.throws(() => lib.addFolder('relative/path'), /完整的資料夾路徑/, 'a relative path is refused');
  assert.throws(() => lib.addFolder(path.join(area, 'nope')), /找不到/, 'a missing folder is refused');
  lib.addFolder(area);
  lib.scan(true);
  let l = lib.list();
  assert.deepEqual(l.folders.map((f) => f.added_by), ['home'], 'the imported folder is dropped once an added folder covers it');
  assert.deepEqual(l.projects.map((p) => p.name).sort(), ['A', 'B'], 'depth 2 finds A and grp/B, not x/y/C, never node_modules');
  assert.equal(l.reports.find((r) => r.dir === a).source, 'feature/A', 'card fields come from guide.json and diff.json');

  // automatic versions: finished (check ok), new content, and unchanged for STABLE_MS
  const idA = l.reports.find((r) => r.dir === a).id;
  assert.equal(lib.versions(idA).length, 0, 'no version before the content has been stable');
  t += STABLE_MS; lib.scan(true);
  assert.equal(lib.versions(idA).length, 1, 'stable and finished: one automatic version');
  for (let i = 0; i < 4; i++) { t += STABLE_MS; lib.scan(true); }
  assert.equal(lib.versions(idA).length, 1, 'unchanged content never adds a version');
  fs.writeFileSync(path.join(a, 'guide.json'), JSON.stringify({ title: 'A2', depth: '導讀' }));
  ok = false; t += 1000; lib.scan(true); t += STABLE_MS; lib.scan(true);
  assert.equal(lib.versions(idA).length, 1, 'check fails (a draft): no automatic version');
  assert.equal(lib.saveVersion(idA).no, 2, 'a draft can still be saved by hand');
  assert.equal(lib.versions(idA)[0].checked, 0, 'and is marked as not checked');
  assert.equal(lib.saveVersion(idA).duplicate, true, 'saving the same content again adds nothing');

  // one final version per report; it cannot be deleted while it is final
  lib.updateVersion(idA, 1, { final: true, label: '交給 PM' });
  lib.updateVersion(idA, 2, { final: true });
  assert.deepEqual(lib.versions(idA).map((v) => v.final), [1, 0], 'marking another final unmarks the first');
  assert.throws(() => lib.deleteVersion(idA, 2), /完成版不能刪除/, 'the final version cannot be deleted');
  assert.equal(lib.fallback(idA), 2, 'the folder is gone: the final version is shown');

  // at most KEEP_AUTO automatic versions; final, labelled and manual ones are never pruned
  ok = true;
  for (let i = 0; i < KEEP_AUTO + 3; i++) {
    fs.writeFileSync(path.join(a, 'guide.json'), JSON.stringify({ title: `A${i + 3}`, depth: '導讀' }));
    t += 1000; lib.scan(true); t += STABLE_MS; lib.scan(true);
  }
  const vs = lib.versions(idA);
  assert.equal(vs.filter((v) => v.trigger === 'auto' && !v.final && !v.label).length, KEEP_AUTO, `at most ${KEEP_AUTO} plain automatic versions`);
  assert.ok(vs.some((v) => v.no === 1) && vs.some((v) => v.no === 2), 'the labelled v1 and the final manual v2 survive');
  assert.equal(Buffer.from(lib.versionFile(idA, 2, 'diagrams/p1.svg')).toString('utf8'), '<svg/>', 'diagrams are saved with the version');
  assert.match(lib.versionPage(idA, 2).html, /page/, 'the page is saved with the version');

  // a version is all or nothing: a build that fails leaves no row
  const before = lib.versions(idA).length;
  lib.close();
  lib = openLibrary(file, { now: () => t, check: () => true, build: () => { throw new Error('build broke'); } });
  fs.writeFileSync(path.join(a, 'guide.json'), JSON.stringify({ title: 'broken', depth: '導讀' }));
  t += 1000; lib.scan(true);
  assert.throws(() => lib.saveVersion(idA), /build broke/, 'the failing build is reported');
  assert.equal(lib.versions(idA).length, before, 'and no half version is left behind');

  // a folder that disappears is marked, not dropped; it comes back when the folder returns
  fs.renameSync(path.join(area, 'A'), path.join(area, 'A-moved'));
  t += 20000; lib.scan(true);
  l = lib.list();
  assert.ok(l.projects.find((p) => p.name === 'A').missing_since, 'a moved project is marked missing');
  assert.ok(l.reports.find((r) => r.id === idA).missing_since, 'and so is its report, which stays listed');
  fs.renameSync(path.join(area, 'A-moved'), path.join(area, 'A'));
  t += 20000; lib.scan(true);
  assert.equal(lib.list().reports.find((r) => r.id === idA).missing_since, null, 'moved back: no longer missing');

  // removing a folder forgets what only it found, except reports with saved versions; no file is deleted
  const areaFolder = lib.list().folders.find((f) => f.path === area);
  lib.removeFolder(areaFolder.id);
  l = lib.list();
  assert.deepEqual(l.reports.map((r) => r.id).sort(), [idA, reportId(b)].sort(), 'reports with versions stay (A and B were auto-saved)');
  assert.equal(l.projects.length, 2, 'projects without any kept report are forgotten');
  assert.ok(fs.existsSync(path.join(a, 'guide.json')) && fs.existsSync(path.join(b, 'guide.json')), 'no report file is deleted');
  lib.close();
  // reopening: the schema is not created twice, the data is kept
  lib = openLibrary(file, { now: () => t, check: () => true, build: () => Buffer.from('x') });
  assert.equal(lib.versions(idA).length, before, 'reopened: versions are kept');
  lib.close();
}

// ---- archive, restore and permanent delete of one conversation; no CLI is ever called ----
{
  const qa = await import('./qa.mjs');
  const { pack } = await import('./answer.mjs');
  const { answerQueue } = await import('./answer-queue.mjs');
  const proj = path.join(tmp, 'proj'), file = (name) => path.join(rep, 'qa', name);
  const first = qa.ask(rep, { thread: 't1', question: '舊問題' }), other = qa.ask(rep, { thread: 't2', question: '別的對話' });
  qa.recordAnswer(rep, first.id, '舊回答'); qa.recordAnswer(rep, other.id, '別的回答');
  fs.appendFileSync(file('questions.jsonl'), 'not json\n');
  const next = () => ({ ...first, id: 'qnext', at: new Date(Date.now() + 1000).toISOString(), question: '新問題' });
  const packed = () => { const s = qa.state(rep); s.questions.push(next()); return pack(rep, next(), proj, s); };
  assert.match(packed(), /舊問題/, 'history carries the earlier question');
  // every question is answered, so the queue starts nothing
  fs.writeFileSync(file('sessions.json'), JSON.stringify({ t1: { cli: 'claude', sessionId: 'a' }, t2: { cli: 'claude', sessionId: 'b' } }));
  const queue = answerQueue(rep, proj, 'auto', () => {});
  assert.equal(queue.archive('t1').count, 1);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file('sessions.json'), 'utf8'))), ['t2'], 'archive forgets the thread session');
  assert.doesNotMatch(packed(), /舊問題/, 'archived questions are not given to the AI');
  assert.throws(() => queue.archive('t1'), { status: 404 });
  queue.stop();
  qa.unarchive(rep, 't1');
  assert.match(packed(), /舊問題/, 'restored history is used again');
  assert.throws(() => qa.purge(rep, 't1'), { status: 404 }, 'only archived questions can be deleted');
  qa.archive(rep, 't1');
  const open = qa.ask(rep, { thread: 't1', question: '還沒回答' });
  assert.throws(() => qa.archive(rep, 't1'), { status: 409 }, 'an unanswered question blocks archiving');
  const lines = (name) => fs.readFileSync(file(name), 'utf8').split('\n');
  const keep = (name) => lines(name).filter((l) => !l.includes(first.id));
  const questions = keep('questions.jsonl'), answers = keep('answers.jsonl');
  qa.purge(rep, 't1');
  assert.deepEqual(lines('questions.jsonl'), questions, 'other question lines stay as they were, unparseable ones too');
  assert.deepEqual(lines('answers.jsonl'), answers);
  assert.deepEqual(qa.state(rep).questions.map((q) => q.id), [other.id, open.id]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file('archived.json'), 'utf8')), []);
  fs.writeFileSync(file('archived.json'), '{');
  assert.throws(() => qa.state(rep), /無法讀取封存紀錄/, 'a broken archive list is not ignored');
  fs.rmSync(path.join(rep, 'qa'), { recursive: true });
}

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
  const none = await fetch(`http://127.0.0.1:${port}${opened.url}api/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thread: 'none' }) });
  assert.equal(none.status, 404, 'nothing to archive is 404');
  const stop = await run(['stop']);
  assert.match(stop.out, /已停止服務/, 'stop ends the server');
  assert.ok(!fs.existsSync(STATE), 'and removes shelf.json');
} finally {
  if (first.exitCode == null) first.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('shelf selftest ok');
