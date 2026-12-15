import fs from 'node:fs';
import path from 'node:path';

// 頁內問答: the page (served by `serve`) appends questions to <work>/qa/questions.jsonl; the AI session runs `qa wait`,
// which exits with the unanswered questions, and posts each answer with `qa answer` (answers.jsonl). Files, not a socket,
// so any CLI that can run a background command (OpenCode, Claude Code, Codex) can be the listener.
const dirOf = (work) => path.join(work, 'qa');
const Q = (work) => path.join(dirOf(work), 'questions.jsonl');
const A = (work) => path.join(dirOf(work), 'answers.jsonl');
const L = (work) => path.join(dirOf(work), 'listener.json');

export const qaDir = dirOf;

function readJsonl(f) {
  let t = '';
  try { t = fs.readFileSync(f, 'utf8'); } catch { return []; }
  return t.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function append(f, rec) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, JSON.stringify(rec) + '\n'); }
// pid = a running `qa wait`; pid null = the listener just handed questions over and is answering them
function mark(work, pid) { fs.mkdirSync(dirOf(work), { recursive: true }); fs.writeFileSync(L(work), JSON.stringify({ pid, at: Date.now() })); }

// After `qa wait` hands questions over, the AI is answering and not waiting; still count it as listening for this long.
const HANDOFF_MS = 10 * 60 * 1000;
export function listening(work) {
  let l;
  try { l = JSON.parse(fs.readFileSync(L(work), 'utf8')); } catch { return false; }
  if (l.pid) { try { process.kill(l.pid, 0); return true; } catch { /* the wait process is gone */ } }
  return Date.now() - (l.at || 0) < HANDOFF_MS;
}

export function state(work) { return { questions: readJsonl(Q(work)), answers: readJsonl(A(work)), listening: listening(work) }; }
export function pending(s) { const done = new Set(s.answers.map((a) => a.id)); return s.questions.filter((q) => !done.has(q.id)); }

const cut = (v, n) => String(v ?? '').slice(0, n);
const pos = (v) => (Number.isInteger(v) && v > 0 ? v : null);
// input comes from the page: keep only known fields, bounded
export function ask(work, q) {
  const question = cut(q.question, 4000).trim();
  if (!question) throw new Error('問題是空的');
  const rec = {
    id: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(),
    thread: cut(q.thread, 300), title: cut(q.title, 200), station: cut(q.station, 200), path: cut(q.path, 500), side: q.side === 'old' ? 'old' : 'new', line: pos(q.line), to: pos(q.to),
    lineText: cut(q.lineText, 500), note: cut(q.note, 1000), question,
  };
  append(Q(work), rec);
  return rec;
}

export function answer(work, id, text) {
  if (!state(work).questions.some((q) => q.id === id)) throw new Error(`找不到問題 ${id}（${Q(work)}）`);
  const a = String(text ?? '').trim();
  if (!a) throw new Error('回答是空的');
  append(A(work), { id, at: new Date().toISOString(), answer: a });
  mark(work, null); // still answering: keep the page's 「AI 在聽」 until the next `qa wait`
  return { text: `已回答 ${id}。還在聽就再執行：code-mentor qa wait --dir "${work}"`, ok: true };
}

// Each question carries its thread's earlier questions and answers, so a follow-up ("那為什麼…") can be answered.
function show(work, qs, s) {
  const ans = Object.fromEntries(s.answers.map((a) => [a.id, a]));
  const where = (q) => `${q.path || ''}${q.line ? `　${q.side === 'old' ? '舊' : '新'} L${q.line}${q.to && q.to > q.line ? '–L' + q.to : ''}` : ''}`;
  return [`報告 ${work} 有 ${qs.length} 個新問題：`, ...qs.map((q) => {
    const before = q.thread ? s.questions.filter((x) => x.thread === q.thread && x.at < q.at) : [];
    return [
      `\n[${q.id}]${q.station ? '　站 ' + q.station : ''}　${where(q)}${q.path || q.line ? '' : '（整站的問題）'}`,
      q.lineText ? `  程式：${q.lineText.trim()}` : '',
      q.note ? `  針對的說明：${q.note.replace(/\n/g, ' ')}` : '',
      ...before.map((x) => `  先前問：${x.question.replace(/\n/g, ' ')}\n  先前答：${ans[x.id] ? ans[x.id].answer.replace(/\n/g, ' ').slice(0, 300) : '（還沒答）'}`),
      `  問題：${q.question}`,
    ].filter(Boolean).join('\n');
  }),
  `\n回答方式：先讀相關程式碼，把 Markdown 回答寫進一個暫存檔，再執行`,
  `  code-mentor qa answer --dir "${work}" --id <問題 id> --file <暫存檔>`,
  `全部回答完再執行 code-mentor qa wait --dir "${work}" 繼續聽（在背景執行）。`].join('\n');
}

// Finite: returns when unanswered questions exist (at once if some are already waiting) or after timeoutSec.
export function wait(work, timeoutSec) {
  const t = Number(timeoutSec || 1800);
  if (!(t > 0)) throw new Error(`--timeout 不是有效的秒數：${timeoutSec}`);
  mark(work, process.pid);
  const quit = () => { try { fs.rmSync(L(work), { force: true }); } catch { /* ignore */ } process.exit(130); };
  process.once('SIGINT', quit); process.once('SIGTERM', quit);
  return new Promise((resolve) => {
    const end = Date.now() + t * 1000;
    const tick = () => {
      const s = state(work), p = pending(s);
      if (p.length) { mark(work, null); clearInterval(timer); resolve({ text: show(work, p, s), ok: true }); return; }
      if (Date.now() >= end) {
        clearInterval(timer); fs.rmSync(L(work), { force: true });
        resolve({ text: `${t} 秒內沒有新問題，已停止聽（頁面會顯示「沒有 AI 在聽」）。要繼續就再執行 code-mentor qa wait --dir "${work}"`, ok: true });
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
  });
}
