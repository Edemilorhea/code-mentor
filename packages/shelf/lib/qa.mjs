import fs from 'node:fs';
import path from 'node:path';

// The shelf server and the manual qa commands share the same append-only history, kept in the report's own qa/ folder.
const dirOf = (work) => path.join(work, 'qa');
const Q = (work) => path.join(dirOf(work), 'questions.jsonl');
const A = (work) => path.join(dirOf(work), 'answers.jsonl');
const L = (work) => path.join(dirOf(work), 'listener.json');
const R = (work) => path.join(dirOf(work), 'archived.json');

export const qaDir = dirOf;

function readJsonl(f) {
  let t = '';
  try { t = fs.readFileSync(f, 'utf8'); } catch { return []; }
  return t.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function append(f, rec) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, JSON.stringify(rec) + '\n'); }
export function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

// ids of archived questions. A broken file throws: ignoring it would give archived content back to the AI.
function archivedIds(work) {
  try {
    const ids = JSON.parse(fs.readFileSync(R(work), 'utf8'));
    if (!Array.isArray(ids)) throw new Error('內容不是陣列');
    return new Set(ids);
  } catch (e) {
    if (e.code === 'ENOENT') return new Set();
    throw new Error(`無法讀取封存紀錄 ${R(work)}：${e.message}`);
  }
}

// After `qa wait` hands questions over, the AI is answering and not waiting; still count it as listening for this long.
const HANDOFF_MS = 10 * 60 * 1000;
function owner(work) {
  let l;
  try { l = JSON.parse(fs.readFileSync(L(work), 'utf8')); } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return null;
    throw e;
  }
  if (Number.isInteger(l?.pid) && l.pid > 0) {
    try { process.kill(l.pid, 0); return l; } catch (e) { return e.code === 'ESRCH' ? null : l; }
  }
  return l?.mode !== 'serve' && l?.pid === null && Date.now() - l.at < HANDOFF_MS ? l : null;
}

// Serialize stale-listener cleanup and handoff claims across CLI processes.
export function claim(work, mode, error = '') {
  fs.mkdirSync(dirOf(work), { recursive: true });
  const file = L(work), lock = `${file}.lock`, tmp = `${file}.${process.pid}.claim`;
  try {
    fs.writeFileSync(tmp, String(process.pid));
    if (fs.existsSync(lock)) {
      try { process.kill(Number(fs.readFileSync(lock, 'utf8')), 0); }
      catch (e) { if (e.code === 'ESRCH') fs.rmSync(lock, { force: true }); }
    }
    fs.linkSync(tmp, lock);
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error('已有 AI 正在接管此報告的問答。');
    throw e;
  } finally { fs.rmSync(tmp, { force: true }); }
  try {
    const current = owner(work);
    if (current?.mode === 'serve') throw new Error('shelf 服務已接管此報告的問答。要手動回答，請先執行 code-mentor-shelf stop，再以 code-mentor-shelf open --answer off 重開。');
    if (current?.pid || (current && mode === 'serve')) throw new Error('已有手動 AI 在聽或回答此報告。');
    writeJson(file, { mode, pid: process.pid, at: Date.now(), error });
  } finally { fs.rmSync(lock, { force: true }); }
  return () => {
    if (owner(work)?.pid === process.pid) fs.rmSync(file, { force: true });
  };
}

export function listening(work) { const l = owner(work); return !!l && !l.error; }

export function state(work) {
  const l = owner(work), latest = new Map();
  for (const a of readJsonl(A(work))) latest.set(a.id, { status: 'ok', cli: '', ms: 0, badCites: [], ...a });
  const archived = archivedIds(work);
  return { questions: readJsonl(Q(work)).map((q) => (archived.has(q.id) ? { ...q, archived: true } : q)), answers: [...latest.values()], listening: !!l && !l.error,
    mode: l?.mode === 'serve' ? 'serve' : 'manual', error: l?.error || '', progress: {} };
}
export function pending(s) { const done = new Set(s.answers.map((a) => a.id)); return s.questions.filter((q) => !done.has(q.id)); }

const fail = (status, message) => Object.assign(new Error(message), { status });
function threadState(work, thread) {
  if (typeof thread !== 'string' || !thread) throw fail(400, '請提供對話 thread');
  const s = state(work);
  return { s, qs: s.questions.filter((q) => q.thread === thread) };
}
function saveArchived(work, ids) { writeJson(R(work), [...ids]); }

export function archive(work, thread) {
  const { s, qs } = threadState(work, thread);
  const active = qs.filter((q) => !q.archived);
  const waiting = new Set(pending(s).map((q) => q.id));
  if (active.some((q) => waiting.has(q.id))) throw fail(409, '還有問題沒回答完，暫時不能封存');
  if (!active.length) throw fail(404, '沒有可封存的問題');
  saveArchived(work, new Set([...archivedIds(work), ...active.map((q) => q.id)]));
  return { count: active.length };
}

function archivedOf(work, thread) {
  const ids = threadState(work, thread).qs.filter((q) => q.archived).map((q) => q.id);
  if (!ids.length) throw fail(404, '沒有已封存的問題');
  return new Set(ids);
}
function forget(work, ids) {
  const left = archivedIds(work);
  for (const id of ids) left.delete(id);
  saveArchived(work, left);
}

export function unarchive(work, thread) {
  const ids = archivedOf(work, thread);
  forget(work, ids);
  return { count: ids.size };
}

// latin1 maps every byte to one character, so the lines that stay are written back exactly as they were
function dropLines(file, ids) {
  let text;
  try { text = fs.readFileSync(file, 'latin1'); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  const kept = text.split('\n').filter((line) => {
    try { return !ids.has(JSON.parse(Buffer.from(line, 'latin1').toString('utf8'))?.id); } catch { return true; }
  });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, kept.join('\n'), 'latin1');
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

export function purge(work, thread) {
  const ids = archivedOf(work, thread);
  // questions first: an answer left without its question is harmless, a question without its answer is asked again
  dropLines(Q(work), ids);
  dropLines(A(work), ids);
  forget(work, ids);
  return { count: ids.size };
}

const cut = (v, n) => String(v ?? '').slice(0, n);
const pos = (v) => (Number.isInteger(v) && v > 0 ? v : null);
// input comes from the page: keep only known fields, bounded
export function ask(work, q) {
  const question = typeof q?.question === 'string' ? cut(q.question, 4000).trim() : '';
  if (!question) throw new Error('問題是空的');
  const rec = {
    id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(),
    thread: cut(q.thread, 300), title: cut(q.title, 200), station: cut(q.station, 200), path: cut(q.path, 500), side: q.side === 'old' ? 'old' : 'new', line: pos(q.line), to: pos(q.to),
    lineText: cut(q.lineText, 500), note: cut(q.note, 1000), question,
  };
  append(Q(work), rec);
  return rec;
}

export function recordAnswer(work, id, answer, meta) {
  append(A(work), { id, at: new Date().toISOString(), answer, status: 'ok', cli: '', ms: 0, badCites: [], ...meta });
}

function handoff(work) {
  writeJson(L(work), { mode: 'manual', pid: null, at: Date.now() });
}

export function answer(work, id, text) {
  if (!state(work).questions.some((q) => q.id === id)) throw new Error(`找不到問題 ${id}（${Q(work)}）`);
  const a = String(text ?? '').trim();
  if (!a) throw new Error('回答是空的');
  const release = claim(work, 'manual');
  try { recordAnswer(work, id, a); handoff(work); } finally { release(); }
  return { text: `已回答 ${id}。還在聽就再執行：code-mentor-shelf qa wait --dir "${work}"`, ok: true };
}

// Each question carries its thread's earlier questions and answers, so a follow-up ("那為什麼…") can be answered.
function show(work, qs, s) {
  const ans = Object.fromEntries(s.answers.map((a) => [a.id, a]));
  const where = (q) => `${q.path || ''}${q.line ? `　${q.side === 'old' ? '舊' : '新'} L${q.line}${q.to && q.to > q.line ? '–L' + q.to : ''}` : ''}`;
  return [`報告 ${work} 有 ${qs.length} 個新問題：`, ...qs.map((q) => {
    const before = q.thread ? s.questions.filter((x) => x.thread === q.thread && x.at < q.at && !x.archived) : [];
    return [
      `\n[${q.id}]${q.station ? '　站 ' + q.station : ''}　${where(q)}${q.path || q.line ? '' : '（整站的問題）'}`,
      q.lineText ? `  程式：${q.lineText.trim()}` : '',
      q.note ? `  針對的說明：${q.note.replace(/\n/g, ' ')}` : '',
      ...before.map((x) => `  先前問：${x.question.replace(/\n/g, ' ')}\n  先前答：${ans[x.id] ? ans[x.id].answer.replace(/\n/g, ' ').slice(0, 300) : '（還沒答）'}`),
      `  問題：${q.question}`,
    ].filter(Boolean).join('\n');
  }),
  `\n回答方式：先讀相關程式碼，把 Markdown 回答寫進一個暫存檔，再執行`,
  `  code-mentor-shelf qa answer --dir "${work}" --id <問題 id> --file <暫存檔>`,
  `全部回答完再執行 code-mentor-shelf qa wait --dir "${work}" 繼續聽（在背景執行）。`].join('\n');
}

// Finite: returns when unanswered questions exist (at once if some are already waiting) or after timeoutSec.
export function wait(work, timeoutSec) {
  const t = Number(timeoutSec || 1800);
  if (!(t > 0)) throw new Error(`--timeout 不是有效的秒數：${timeoutSec}`);
  const release = claim(work, 'manual');
  const quit = () => { release(); process.exit(130); };
  process.once('SIGINT', quit); process.once('SIGTERM', quit);
  return new Promise((resolve) => {
    const end = Date.now() + t * 1000;
    const tick = () => {
      const s = state(work), p = pending(s);
      if (p.length) { handoff(work); clearInterval(timer); resolve({ text: show(work, p, s), ok: true }); return; }
      if (Date.now() >= end) {
        clearInterval(timer);
        resolve({ text: `${t} 秒內沒有新問題，已停止聽（頁面會顯示「沒有 AI 在聽」）。要繼續就再執行 code-mentor-shelf qa wait --dir "${work}"`, ok: true });
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
  }).finally(() => {
    process.off('SIGINT', quit); process.off('SIGTERM', quit);
    release();
  });
}
