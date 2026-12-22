import fs from 'node:fs';
import path from 'node:path';
import { loadWork, resolveRef } from '@edemilorhea/code-mentor/api';

// answer rules sent with every question (qa.md) and with a request to be taught (qa-teaching.md)
const refs = new URL('../rules/', import.meta.url);
const brief = /簡短|簡潔|簡答|一句話|只[說要]結論|長話短說|(?:不用|不必|不要)(?:太)?(?:詳細|深入)/;
const teaching = /詳細|細講|講細|深入|從頭|一步一步|一步步|逐[行步段]|帶我[讀看]|為什麼要?這樣設計|拆解|看不懂|沒看懂|不明白|還是[沒不]懂|換個說法/;

const clip = (s, n) => String(s ?? '').slice(0, n);
const sensitive = /^(?:\.git|\.code-mentor|\.ssh|\.aws|\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|ed25519|ecdsa).*|(?:credentials?|secrets?)(?:\..*)?|.*\.(?:pem|key|pfx|p12|jks))$/i;

function safePath(p) {
  return typeof p === 'string' && p.length <= 500 && !/[\\:\x00-\x1f]/.test(p)
    && p.split('/').every((part) => part && !/[. ]$/.test(part) && !sensitive.test(part)
      && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
}

function report(cwd, work) {
  // loadWork reads these files and merges every JSON file in stations/.
  if (!fs.lstatSync(work).isDirectory()) throw new Error('無效的報告資料夾');
  for (const name of ['guide.json', 'diff.json', 'stations']) {
    const p = path.join(work, name);
    if (name === 'stations' && !fs.existsSync(p)) continue;
    const stat = fs.lstatSync(p);
    if (name !== 'stations' ? !stat.isFile() : !stat.isDirectory()) throw new Error(`無效的報告路徑：${name}`);
    if (name === 'stations') {
      for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
        if (entry.name.endsWith('.json') && !entry.isFile()) throw new Error('無效的站檔路徑');
      }
    }
  }
  return loadWork(cwd, work);
}

function history(q, state) {
  if (!q.thread || !state) return [];
  const answers = new Map(state.answers.map((a) => [a.id, a]));
  const before = [];
  for (const x of state.questions) {
    if (x.id === q.id) break;
    if (x.archived || x.thread !== q.thread || x.at > q.at) continue;
    const a = answers.get(x.id);
    if (!a?.answer || a.at > q.at || a.error || (a.status && a.status !== 'ok')) continue;
    before.push({ 問: clip(x.question, 200), 答: clip(a.answer, 350) });
  }
  return before.slice(-3);
}

function excerpt(hunks, focus, budget) {
  const out = [];
  const side = focus?.side === 'old' ? 'o' : 'n';
  for (const h of hunks) {
    const i = focus?.line ? h.lines.findIndex((l) => l[side] >= focus.line && l[side] <= Math.max(focus.line, focus.to || 0))
      : h.lines.findIndex((l) => l.t !== ' ');
    if (focus?.line && i < 0) continue;
    const start = Math.max(0, i - 3);
    for (const l of h.lines.slice(start, start + (focus ? 80 : 24))) {
      const no = `${l.o != null ? `舊${l.o}` : ''}${l.n != null ? `新${l.n}` : ''}`;
      const row = `${no} ${l.t}${clip(l.s, 300)}`;
      if (row.length > budget) return out;
      out.push(row);
      budget -= row.length + 1;
    }
  }
  return out;
}

export function pack(work, q, cwd, state) {
  const { guide, diff } = report(cwd, work);
  const scenarios = guide.scenarios || [];
  const scenario = scenarios.find((sc) => sc.stations?.some((s) => s.id === q.station));
  const station = scenario?.stations.find((s) => s.id === q.station);
  const note = q.thread?.startsWith('n:') || q.line || q.note;
  const groups = new Map();
  function include(ref) {
    if (!ref) return;
    const { file, hunk } = ref;
    if (!file || (q.path && file.path !== q.path) || !safePath(file.path) || (file.oldPath && !safePath(file.oldPath))) return;
    if (!groups.has(file)) groups.set(file, new Set());
    const set = groups.get(file);
    for (const h of hunk ? [hunk] : file.hunks) set.add(h);
  }
  const wholeFile = q.path && !note;
  if (wholeFile || (!q.station && q.path)) {
    include({ file: diff.files.find((f) => f.path === q.path) });
  } else if (station) {
    for (const ref of station.hunks || []) include(resolveRef(diff, ref));
  }
  const stations = q.note ? [] : station && !wholeFile ? [station] : scenarios.flatMap((sc) => sc.stations || []);
  const files = [];
  const budget = Math.floor(9000 / Math.min(groups.size || 1, 12));
  const noteLimit = note ? 1 : Math.min(5, Math.ceil(budget / 800));
  for (const [file, hunks] of [...groups].slice(0, 12)) {
    const meta = guide.files?.[file.path];
    const notes = [];
    for (const s of stations) {
      for (const n of s.notes || []) {
        const ref = resolveRef(diff, n.hunk);
        if (ref?.file !== file || (ref.hunk && !hunks.has(ref.hunk))) continue;
        if (note && (n.line !== q.line || (n.side || 'new') !== (q.side || 'new') || (n.to || null) !== (q.to || null))) continue;
        notes.push({ side: n.side || 'new', line: n.line, to: n.to, text: clip(n.text, 300) });
        if (notes.length >= noteLimit) break;
      }
      if (notes.length >= noteLimit) break;
    }
    files.push({
      path: file.path, oldPath: file.oldPath !== file.path ? file.oldPath : undefined,
      目的: clip(meta?.purpose, 250), 說明: clip(meta?.summary || meta?.explain, 350), notes,
      程式節錄: excerpt(hunks, note ? q : null, budget),
    });
  }
  const context = {
    問題: clip(q.question, 4000), 範圍: note ? '說明' : q.path ? '整檔' : '整站',
    站: q.station, 檔案: q.path, side: q.side, line: q.line, to: q.to, 指定說明: clip(q.note, 1000),
    先前問答: history(q, state), 情境: clip(scenario?.title, 200), 站名: clip(station?.title, 200),
    狀況: clip(station?.situation, 500), 目的: clip(station?.purpose, 500), 做法: clip(station?.did, 700),
    呼叫鏈: clip(station?.chain, 800), 檔案節錄: files,
  };
  let json = JSON.stringify(context);
  while (json.length > 24000 && files.length) {
    const rows = files.at(-1).程式節錄;
    if (files.length === 1 && rows.length > 4) rows.length = Math.ceil(rows.length / 2);
    else files.pop();
    json = JSON.stringify(context);
  }
  // A follow-up inherits evidence from the thread, not the previous turn's requested depth.
  const instructions = ['qa.md'];
  if (!brief.test(q.question) && teaching.test(q.question)) instructions.push('qa-teaching.md');
  const rules = instructions.map(name => fs.readFileSync(new URL(name, refs), 'utf8').trim());
  return [...rules, json].join('\n');
}

function lineCount(cwd, name) {
  if (!safePath(name)) return 0;
  try {
    let p = cwd;
    for (const part of name.split('/')) {
      p = path.join(p, part);
      if (fs.lstatSync(p).isSymbolicLink()) return 0;
    }
    const stat = fs.statSync(p);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return 0;
    const text = fs.readFileSync(p, 'utf8');
    if (!text || text.includes('\0')) return 0;
    let lines = text.endsWith('\n') ? 0 : 1;
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') lines++;
    return lines;
  } catch (e) { return e.code === 'ENOENT' ? null : 0; }
}

export function checkCites(text, cwd, work, sourcePath) {
  const bad = new Set(), counts = new Map();
  const dir = safePath(sourcePath) ? path.posix.dirname(sourcePath) : null;
  let names;
  function count(name) {
    if (!counts.has(name) && counts.size < 64) counts.set(name, lineCount(cwd, name));
    return counts.get(name);
  }
  function lookup(name) {
    if (!safePath(name)) return 0;
    if (name.includes('/')) return count(name) ?? 0;
    if (dir) {
      const local = count(path.posix.join(dir, name));
      if (local != null) return local;
    }
    if (work) {
      if (!names) {
        names = new Map();
        try {
          const p = path.join(work, 'diff.json');
          if (!fs.lstatSync(work).isDirectory() || !fs.lstatSync(p).isFile()) return count(name) ?? 0;
          for (const f of JSON.parse(fs.readFileSync(p, 'utf8')).files) {
            if (!safePath(f.path)) continue;
            const base = path.posix.basename(f.path);
            names.set(base, names.has(base) ? null : f.path);
          }
        } catch { /* A direct project path still works without a report. */ }
      }
      if (names.get(name)) return count(names.get(name)) ?? count(name) ?? 0;
    }
    return count(name) ?? 0;
  }
  const cite = /(?:^|[\s*`'"(（【「\[，、。；：,;])((?:[A-Za-z]:)?[\p{L}\p{N}_.@$/\\+-]{1,500}):L?(\d+)(?:\s*[-–—~]\s*L?(\d+))?/gu;
  for (const [raw, file, from, to] of text.matchAll(cite)) {
    const name = file.replaceAll('\\', '/').replace(/^\.\//, '');
    if (!name.includes('.') && !name.includes('/')) continue;
    const end = Number(to ?? from);
    if (+from < 1 || end < +from || end > lookup(name)) bad.add(raw.slice(raw.indexOf(file)));
  }
  return [...bad];
}
