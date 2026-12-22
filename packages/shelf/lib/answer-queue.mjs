import fs from 'node:fs';
import path from 'node:path';
import { archive, claim, pending, qaDir, recordAnswer, state, writeJson } from './qa.mjs';
import { pack, checkCites } from './answer.mjs';
import { agent, deleteSession, resolveCli, runAnswer } from './answer-cli.mjs';

const reason = (e) => String(e?.message || e || '回答失敗').split(/\r?\n/)[0].slice(0, 300);

// How many answers may run at once across every report the server has open. Each answer is a CLI process.
export function pool(max) { return { max, busy: 0, wake: new Set() }; }

const sessionsFile = (work) => path.join(qaDir(work), 'sessions.json');

function loadSessions(work) {
  const sessions = new Map();
  try {
    const saved = JSON.parse(fs.readFileSync(sessionsFile(work), 'utf8'));
    for (const [thread, session] of Object.entries(saved)) {
      if (typeof session?.sessionId === 'string') sessions.set(thread, session);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`無法讀取問答工作階段：${reason(e)}`);
  }
  return sessions;
}

function saveSessions(work, sessions) {
  try { writeJson(sessionsFile(work), Object.fromEntries(sessions)); }
  catch (e) { console.warn(`無法保存問答工作階段：${reason(e)}`); }
}

// Archive a thread and forget its CLI session, so the next question starts fresh. Also used without a queue
// (--answer off): a session saved by an earlier run must not be resumed later.
export function archiveThread(work, cwd, thread, sessions = loadSessions(work)) {
  const result = archive(work, thread);
  const previous = sessions.get(thread);
  if (previous) {
    sessions.delete(thread);
    saveSessions(work, sessions);
    if (previous.cli === 'opencode') {
      deleteSession(previous.sessionId, cwd).catch((e) => console.warn(`無法刪除舊的 OpenCode 工作階段：${reason(e)}`));
    }
  }
  return result;
}

export function answerQueue(work, cwd, requested, notify, slots = pool(2)) {
  let cli, error = '';
  try { cli = resolveCli(requested); } catch (e) { error = reason(e); }
  const release = claim(work, 'serve', error);
  const sessions = loadSessions(work), progress = new Map(), running = new Set(), waiting = [];
  const controller = new AbortController(), { signal } = controller;
  function update(id, message) {
    if (signal.aborted || progress.get(id) === message) return;
    progress.set(id, message);
    notify();
  }

  async function run(q, thread) {
    const start = Date.now();
    update(q.id, '準備回答');
    const previous = sessions.get(thread);
    let answer, status = 'ok', badCites = [];
    try {
      const result = await runAnswer({
        cli, cwd, prompt: pack(work, q, cwd, state(work)), signal,
        sessionId: previous?.cli === cli ? previous.sessionId : undefined,
        onProgress: (message) => update(q.id, message),
      });
      if (signal.aborted) return;
      answer = result.text.trim();
      if (!answer) throw new Error('AI 沒有回傳回答');
      badCites = checkCites(answer, cwd, work, q.path);
      if (result.sessionId) {
        sessions.set(thread, { cli, sessionId: result.sessionId });
        saveSessions(work, sessions);
      }
    } catch (e) {
      if (signal.aborted) return;
      status = 'error';
      answer = reason(e);
      if (previous?.cli === cli) {
        sessions.delete(thread);
        saveSessions(work, sessions);
      }
    }
    recordAnswer(work, q.id, answer, { cli, agent: cli === 'opencode' ? agent : undefined, status, badCites, ms: Date.now() - start });
  }

  // one question per thread at a time; the slots are shared with the other reports' queues
  function pump() {
    while (!signal.aborted && slots.busy < slots.max) {
      const i = waiting.findIndex((q) => !running.has(q.thread || q.id));
      if (i < 0) return;
      const [q] = waiting.splice(i, 1), thread = q.thread || q.id;
      running.add(thread);
      slots.busy++;
      run(q, thread).catch((e) => {
        error = `無法保存回答：${reason(e)}`;
        console.error(error);
      }).finally(() => {
        running.delete(thread);
        progress.delete(q.id);
        slots.busy--;
        if (signal.aborted) {
          if (!running.size) release();
        } else notify();
        for (const wake of [...slots.wake]) wake(); // a freed slot may start a question of any report
      });
    }
  }
  slots.wake.add(pump);

  function enqueue(q) {
    if (progress.has(q.id)) throw new Error('此問題已在排隊或回答中');
    if (!cli) { notify(); return; }
    waiting.push(q);
    update(q.id, '排隊中');
    pump();
  }

  if (error) console.warn(error);
  else {
    try { for (const q of pending(state(work))) enqueue(q); }
    catch (e) { release(); throw e; }
  }
  return {
    enqueue,
    retry(id) {
      if (!cli) throw Object.assign(new Error(error), { status: 503 });
      if (typeof id !== 'string' || !id) throw new Error('請提供問題 id');
      const s = state(work), q = s.questions.find((q) => q.id === id);
      if (!q) throw Object.assign(new Error('找不到問題'), { status: 404 });
      if (q.archived) throw Object.assign(new Error('這個問題已封存，請先還原'), { status: 409 });
      const last = s.answers.find((a) => a.id === id);
      if (progress.has(id) || !last) {
        throw Object.assign(new Error('此問題已在排隊或回答中'), { status: 409 });
      }
      if (last.status !== 'error') throw Object.assign(new Error('只能重試失敗的問題'), { status: 409 });
      enqueue(q);
      return q;
    },
    archive(thread) {
      if (state(work).questions.some((q) => q.thread === thread && progress.has(q.id))) {
        throw Object.assign(new Error('還有問題沒回答完，暫時不能封存'), { status: 409 });
      }
      return archiveThread(work, cwd, thread, sessions);
    },
    snapshot: () => ({ ...state(work), cli, error, progress: Object.fromEntries(progress) }),
    stop() {
      slots.wake.delete(pump);
      controller.abort();
      waiting.length = 0;
      if (!running.size) release();
    },
  };
}
