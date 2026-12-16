import fs from 'node:fs';
import path from 'node:path';
import { resolveRef } from './collect.mjs';
import { DEPTHS } from './prompt-help.mjs';
import { resolveTables, ACCESS } from './efsnapshot.mjs';

// File kinds; '資料庫' is the pre-0.1.116 name of '資料模型' and is still accepted.
const KINDS = ['前端', '後端', '資料模型', '其他', '資料庫'];
// Note tiers: core shows in every view, detail only in the 前端／後端／資料模型 views.
const TIERS = ['core', 'detail'];
// File role tags; must match ROLES in templates/js-diff.js.
const ROLES = ['測試', '產生檔', '前端頁面', '前端元件', '前端 Model', '前端 Service', 'API 入口', '跨模組契約', '規則', 'Handler', '後端 Command／Query', 'API DTO', 'Entity', '後端 Service', 'DB 設定', '設定／資料', '其他'];
// Old role names still accepted: '後端 Model' (before the split into API DTO／Entity) shows as API DTO.
const OLD_ROLES = ['後端 Model'];
// An EF migration's main file (<time>_<name>.cs), not its Designer or the model snapshot.
const isMigrationMain = (p) => /(^|\/)migrations\/.*\.cs$/i.test(p) && !/\.designer\.cs$/i.test(p) && !/modelsnapshot\.cs$/i.test(p);

// Every station + mechanism, with a label for messages.
export function units(guide) {
  const u = [];
  for (const sc of guide.scenarios || []) for (const s of sc.stations || []) u.push({ kind: 'station', label: `情境 ${sc.id}/站 ${s.id}`, s, sc });
  for (const m of guide.mechanisms || []) u.push({ kind: 'mechanism', label: `機制 ${m.id}`, s: m });
  return u;
}

// "<hunkId|fileId>:<line>" must point at a line (new or old number) inside that hunk/file.
export function seeOk(diff, ref) {
  const m = /^(.+):(\d+)$/.exec(String(ref || ''));
  if (!m) return false;
  const r = resolveRef(diff, m[1]);
  if (!r) return false;
  const ln = +m[2];
  return (r.hunk ? [r.hunk] : r.file.hunks).some((h) => h.lines.some((l) => l.n === ln || l.o === ln));
}

// Validate one note-like object (station note or logic step); returns error strings.
export function noteErrors(diff, label, n) {
  const errors = [];
  const r = n.hunk && resolveRef(diff, n.hunk);
  if (!r) return [`${label}: note 的 hunk "${n.hunk}" 不存在`];
  const hs = r.hunk ? [r.hunk] : r.file.hunks;
  const key = n.side === 'old' ? 'o' : 'n';
  if (!hs.some((h) => h.lines.some((l) => l[key] === n.line))) {
    errors.push(`${label}: note 的 line ${n.line}（${n.side === 'old' ? 'old' : 'new'}）不在 ${n.hunk} 內`);
  }
  if (n.to != null) {
    if (typeof n.to !== 'number' || n.to < n.line) errors.push(`${label}: note 的 to (${n.to}) 必須是 >= line (${n.line}) 的數字`);
    else if (!hs.some((h) => h.lines.some((l) => l[key] === n.to))) errors.push(`${label}: note 的 to ${n.to} 不在 ${n.hunk} 內`);
  }
  if (n.see && !seeOk(diff, n.see)) errors.push(`${label}: note 的 see "${n.see}" 目標不存在（格式 hunkId:line）`);
  return errors;
}

// An added line that saves to the database. Only SaveChanges: Add( also matches list.Add and services.AddScoped,
// and a migration changes the schema, not the data.
const SAVE_RE = /\bSaveChanges(Async)?\s*\(/;
export function savesData(diff, ref) {
  const r = resolveRef(diff, ref);
  if (!r || r.file.generated) return false;
  return (r.hunk ? [r.hunk] : r.file.hunks).some((h) => h.lines.some((l) => l.t === '+' && SAVE_RE.test(l.s)));
}

// 閱讀順序: each readingOrders entry lists every spine exactly once; at most one is the default.
// Features, scenarios and stations follow the spines (lib/order.mjs), so only spines are written.
function checkReadingOrders(guide, errors) {
  const ro = guide.readingOrders;
  if (ro === undefined) return;
  if (!Array.isArray(ro)) { errors.push('readingOrders 必須是陣列'); return; }
  const all = (Array.isArray(guide.spines) ? guide.spines : []).map((s) => s.id);
  const ids = new Set();
  ro.forEach((o, i) => {
    const L = `閱讀順序 ${o.id ?? '#' + (i + 1)}`;
    if (!String(o.id ?? '').trim()) errors.push(`${L}: 缺少 id`); else if (ids.has(o.id)) errors.push(`${L}: id 重複`);
    ids.add(o.id);
    if (!String(o.label ?? '').trim()) errors.push(`${L}: 缺少 label（切換鈕上的字）`);
    for (const k of ['features', 'stations']) if (o[k] !== undefined) errors.push(`${L}: 不要寫 ${k}：功能和站的順序由 spines 推出來（寫法見 references/spine.md「閱讀順序」）`);
    if (!Array.isArray(o.spines)) { errors.push(`${L}: spines 必須是陣列`); return; }
    const seen = new Set();
    for (const id of o.spines) {
      if (!all.includes(id)) errors.push(`${L}: spines 的 "${id}" 不是存在的主線`);
      else if (seen.has(id)) errors.push(`${L}: spines 的 "${id}" 重複`);
      seen.add(id);
    }
    const miss = all.filter((id) => !seen.has(id));
    if (miss.length) errors.push(`${L}: spines 漏了 ${miss.join('、')}：每種順序都要列出全部主線`);
  });
  const d = ro.filter((o) => o.default === true).length;
  if (d > 1) errors.push(`readingOrders 有 ${d} 個 default，最多一個`);
}

// A feature's spines: features[].spines (array), or the older single features[].spine.
export const featSpines = (f) => (Array.isArray(f.spines) ? f.spines : f.spine != null && f.spine !== '' ? [f.spine] : []);

// Every step of a feature's spine should land on that feature's stations: its stations, their sub-stations and
// parent stations, plus every shared station. 3 or more off-feature steps in one spine is an error (a mislabelled spine).
function checkSpineStations(guide, feats, warnings, errors) {
  const all = (guide.scenarios || []).flatMap((sc) => sc.stations || []);
  const shared = new Set(all.filter((s) => s.shared === true).map((s) => s.id));
  const parentOf = new Map(all.map((s) => [s.id, s.parent || null]));
  const spines = new Map((Array.isArray(guide.spines) ? guide.spines : []).map((s) => [s.id, s]));
  feats.forEach((f, i) => {
    const ps = featSpines(f).filter((id) => spines.has(id));
    if (!ps.length) return;
    const ok = new Set(shared);
    for (const id of f.stations || []) {
      ok.add(id);
      if (parentOf.get(id)) ok.add(parentOf.get(id));
      for (const s of all) if (s.parent === id) ok.add(s.id);
    }
    const name = f.title || `#${i + 1}`;
    for (const pid of ps) {
      const off = [];
      (spines.get(pid).steps || []).forEach((st, k) => { if (st.station && !ok.has(st.station)) off.push([k + 1, st.station]); });
      if (off.length >= 3) errors.push(`主線 ${pid} 有 ${off.length} 步（第 ${off.map((x) => x[0]).join('、')} 步）標在不屬於功能「${name}」的站，也不是共用站：檢查是否把整條主線標錯站，或把這些站加進功能、標 shared`);
      else for (const [k, sid] of off) warnings.push(`主線 ${pid} 第 ${k} 步標在 ${sid}，不屬於功能「${name}」的站，也不是共用站。檢查是否標錯站，或把 ${sid} 加進功能「${name}」`);
    }
  });
}

// Two things the reader needs once a report has several flows, which the 2026-12-08 runs left out because both were "optional":
// a station that spines of two or more features step on is shared (explained once), and two or more spines need the
// two reading orders (確認需求 / 修改程式). Warnings: a guide with one flow, or at 概覽, is not asked for either.
function checkSharedAndOrders(guide, feats, warnings) {
  if (guide.depth !== '導讀' && guide.depth !== '教學') return;
  const spines = Array.isArray(guide.spines) ? guide.spines : [];
  if (spines.length >= 2 && !(Array.isArray(guide.readingOrders) && guide.readingOrders.length)) {
    warnings.push(`有 ${spines.length} 條主線但沒有 readingOrders：至少寫「確認需求」（default）和「修改程式」兩種閱讀順序，讀者才能選先看流程還是先看共用零件（寫法見 skill 的 references/spine.md「閱讀順序」）`);
  }
  const all = (guide.scenarios || []).flatMap((sc) => sc.stations || []);
  const byId = new Map(all.map((s) => [s.id, s]));
  const spineOwner = new Map();
  feats.forEach((f, i) => { for (const id of featSpines(f)) spineOwner.set(id, i); });
  const users = new Map(); // station id -> feature indexes whose spines step on it
  for (const sp of spines) {
    const owner = spineOwner.get(sp.id);
    if (owner === undefined) continue;
    for (const st of sp.steps || []) if (st.station && byId.has(st.station)) users.set(st.station, (users.get(st.station) || new Set()).add(owner));
  }
  for (const [id, fs] of users) {
    if (fs.size < 2 || byId.get(id).shared === true) continue;
    warnings.push(`站 ${id}: ${fs.size} 個功能（${[...fs].map((i) => `「${feats[i].title || '#' + (i + 1)}」`).join('、')}）的主線都用到它，但沒有標 shared: true（共用站只在第一個用到它的功能講一次，其他功能的主線步驟會標「共用」）`);
  }
}

// 主線 (spines): one per user action that writes data, from the button to the tables.
function checkSpines(diff, guide, stationIds, errors, warnings) {
  const sp = guide.spines;
  if (sp !== undefined && !Array.isArray(sp)) { errors.push('spines 必須是陣列'); return; }
  const ids = new Set();
  // evidence: every claim points at code ("ref": "fN#k:line"), or says it is unverified
  const src = (label, x) => {
    if (x.ref !== undefined && !seeOk(diff, x.ref)) errors.push(`${label}: ref "${x.ref}" 目標不存在（格式 hunkId:line）`);
    else if (x.ref === undefined && !x.unverified) warnings.push(`${label}: 沒有出處：填 ref（hunkId:line）指到程式，或設 unverified: true`);
  };
  (sp || []).forEach((s, i) => {
    const id = s.id ?? `#${i + 1}`, L = `主線 ${id}`;
    if (!s.id) errors.push(`${L}: 缺少 id`); else if (ids.has(s.id)) errors.push(`${L}: id 重複`);
    ids.add(s.id);
    if (!String(s.title || '').trim()) errors.push(`${L}: 缺少 title`);
    const steps = Array.isArray(s.steps) ? s.steps : [];
    if (!steps.length) errors.push(`${L}: steps 不可為空`);
    if (!s.diagram?.nodes?.length && !s.diagramFile) warnings.push(`${L}: 缺少 diagram（流程圖），或用 diagramFile 指向細節圖`);
    steps.forEach((st, k) => {
      const l = `${L}/步 ${k + 1}`;
      if (!String(st.does || '').trim()) errors.push(`${l}: 缺少 does`);
      if (st.file !== undefined && !resolveRef(diff, st.file)) errors.push(`${l}: file "${st.file}" 不在 diff 中`);
      if (!st.station) warnings.push(`${l}: 沒有連到任何站（station）`);
      else if (!stationIds.has(st.station)) errors.push(`${l}: station "${st.station}" 不存在`);
      src(l, st);
    });
    if (!steps.some((st) => String(st.writes || '').trim())) warnings.push(`${L}: 沒有任何一步寫了 writes（寫入哪張表）：只讀的操作不需要主線`);
    const ex = s.example;
    if (ex !== undefined && !Array.isArray(ex)) errors.push(`${L}: example 必須是陣列`);
    else if (!(ex || []).length) { if (guide.depth === '教學') warnings.push(`${L}: 缺少 example（一筆範例資料）`); }
    else ex.forEach((r, k) => { const l = `${L}/範例 ${k + 1}`; if (!String(r.table || '').trim()) errors.push(`${l}: 缺少 table`); src(l, r); });
    const fl = s.failure;
    if (fl !== undefined && !Array.isArray(fl)) errors.push(`${L}: failure 必須是陣列`);
    else if (!(fl || []).length) warnings.push(`${L}: 缺少 failure（失敗路徑）`);
    else fl.forEach((f, k) => { const l = `${L}/失敗 ${k + 1}`; if (!String(f.leaves || '').trim()) warnings.push(`${l}: 缺少 leaves（會留下什麼）`); src(l, f); });
    if (!String(s.recall || '').trim()) warnings.push(`${L}: 缺少 recall（重述題）`);
  });
  const feats = Array.isArray(guide.features) ? guide.features : [];
  const used = new Set();
  for (const [i, f] of feats.entries()) {
    if (f.spine !== undefined && f.spines !== undefined) errors.push(`功能 ${i + 1}: spine 與 spines 只能填一個（多條主線用 spines 陣列）`);
    if (f.spines !== undefined && !Array.isArray(f.spines)) { errors.push(`功能 ${i + 1}: spines 必須是陣列`); continue; }
    for (const id of featSpines(f)) { used.add(id); if (!ids.has(id)) errors.push(`功能 ${i + 1}: spine "${id}" 不存在`); }
  }
  if (feats.length) for (const s of sp || []) if (s.id && !used.has(s.id)) warnings.push(`主線 ${s.id} 沒有掛在任何功能下，讀者從功能總覽點不到`);
  checkSpineStations(guide, feats, warnings, errors);
  checkReadingOrders(guide, errors);
  checkSharedAndOrders(guide, feats, warnings);
  // 教學 with writes and no spine is an error, not a warning: this is how ACM01 went without one.
  // noSpine: "<reason>" exempts a guide whose SaveChanges are not user actions (seed, scripts).
  if (guide.depth === '教學' && !(sp || []).length && !String(guide.noSpine || '').trim() && diff.files.some((f) => savesData(diff, f.id))) {
    errors.push('depth 是「教學」，程式有 SaveChanges（寫入資料），但沒有 spines（主線）：每個會寫入的使用者操作寫一條；確定不是使用者操作時填 noSpine 說明原因（寫法見 skill 的 references/spine.md）');
  }
}

// Same rule as diagLink in templates/js-highlight.js: only diagrams/… relative paths, no "..", no scheme.
export const diagPathOk = (p) => /^diagrams\/[^:\\]+$/.test(p) && !/(^|\/)\.\.(\/|$)/.test(p);
const LINK_RE = /\[([^\]]+)\]\((diagrams\/[^)\s]+)\)/g;

// Diagram files and [text](diagrams/…) links must exist in the work folder. Skipped when no dir is given (selftest).
function checkDiagramFiles(guide, dir, errors) {
  const exists = (p) => !dir || fs.existsSync(path.join(dir, p));
  const owners = [...(guide.spines || []).map((s, i) => [`主線 ${s.id ?? '#' + (i + 1)}`, s]), ...(guide.mechanisms || []).map((m, i) => [`機制 ${m.id ?? '#' + (i + 1)}`, m])];
  for (const [label, o] of owners) {
    if (o.diagramFile === undefined) continue;
    if (!diagPathOk(String(o.diagramFile))) errors.push(`${label}: diagramFile "${o.diagramFile}" 只能是 diagrams/ 開頭的相對路徑`);
    else if (!exists(o.diagramFile)) errors.push(`${label}: diagramFile "${o.diagramFile}" 不存在於工作資料夾`);
  }
  const seen = new Set();
  const walk = (v) => {
    if (typeof v === 'string') { for (const m of v.matchAll(LINK_RE)) if (diagPathOk(m[2]) && !seen.has(m[2])) { seen.add(m[2]); if (!exists(m[2])) errors.push(`連結 [${m[1]}](${m[2]})：檔案不存在於工作資料夾`); } }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(guide);
}

// Built-in diagrams are meant as a quick sketch; long labels and wide fan-outs do not fit the page.
function checkDiagramSize(guide, warnings) {
  const owners = [...(guide.spines || []).map((s, i) => [`主線 ${s.id ?? '#' + (i + 1)}`, s.diagram]), ...(guide.mechanisms || []).map((m, i) => [`機制 ${m.id ?? '#' + (i + 1)}`, m.diagram])];
  for (const [label, d] of owners) {
    if (!d?.nodes?.length) continue;
    for (const n of d.nodes) if ([...String(n.label ?? n.id)].length > 24) warnings.push(`${label}: 節點 ${n.id} 的 label 超過 24 字：Handler 名稱、檔案 id、表名放進 steps，圖只寫「模組＋動作」`);
    const out = new Map();
    for (const e of d.edges || []) {
      if ([...String(e.label || '')].length > 12) warnings.push(`${label}: 邊 ${e.from}→${e.to} 的 label 超過 12 字：只寫編號或留空`);
      (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e);
    }
    for (const [id, es] of out) if (es.length > 3 && es.every((e) => String(e.label || '').trim())) warnings.push(`${label}: 節點 ${id} 連出 ${es.length} 條都有 label 的邊：改用 diagramFile 畫 sequence 圖`);
  }
}

// Non-generated hunks a station cites, a whole-file ref expanded to its hunks, minus files.skipHunks.
function citedHunks(diff, guide, s) {
  const out = new Map();
  for (const ref of s.hunks || []) {
    const r = resolveRef(diff, ref);
    if (!r || r.file.generated) continue;
    const skip = guide.files?.[r.file.path]?.skipHunks || [];
    for (const h of r.hunk ? [r.hunk] : r.file.hunks) if (!skip.includes(h.id)) out.set(h.id, h);
  }
  return [...out.values()];
}

// A note lands in hunk h when its line..to range touches a line of h (same side rule as noteErrors).
function noteIn(diff, n, h) {
  const r = n.hunk && resolveRef(diff, n.hunk);
  if (!r || (r.hunk ? r.hunk.id !== h.id : !r.file.hunks.includes(h))) return false;
  const key = n.side === 'old' ? 'o' : 'n';
  const to = typeof n.to === 'number' && n.to >= n.line ? n.to : n.line;
  return h.lines.some((l) => l[key] != null && l[key] >= n.line && l[key] <= to);
}

// Project root above a work folder (<root>/.code-mentor/...): the nearest ancestor that holds .git.
export function rootOf(dir) {
  for (let d = dir && path.resolve(dir); d; ) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) return undefined;
    d = up;
  }
  return undefined;
}

// 資料表: guide.tables merged with their snapshots. File checks need root; without one (selftest) they are skipped.
function checkTables(guide, root, errors, warnings) {
  const tb = guide.tables;
  if (tb !== undefined && !Array.isArray(tb)) { errors.push('tables 必須是陣列'); return; }
  if (!(tb || []).length) {
    if ((guide.depth === '導讀' || guide.depth === '教學') && !String(guide.noTables || '').trim()) warnings.push('沒有 tables（資料表）：功能有讀寫資料表時要列出；確定沒有就填 noTables');
    return;
  }
  const r = resolveTables(guide, root);
  errors.push(...r.errors);
  const ids = new Set([...units(guide).filter((u) => u.kind === 'station').map((u) => u.s.id), ...(guide.spines || []).map((s) => s.id)]);
  // two or more databases: every table must say which one, since same-named tables are told apart by it
  const dbs = new Set(r.tables.map((t) => String(t.database ?? '').trim()).filter(Boolean));
  if (dbs.size >= 2) for (const [i, t] of r.tables.entries()) if (!String(t.database ?? '').trim()) errors.push(`資料表 ${t.id ?? '#' + (i + 1)}: 功能讀寫 ${dbs.size} 個資料庫（${[...dbs].join('、')}），每張表都要填 database`);
  const xl = guide.crossDbLinks;
  if (xl !== undefined && !Array.isArray(xl)) errors.push('crossDbLinks 必須是陣列');
  else (xl || []).forEach((x, i) => {
    for (const k of ['from', 'to']) {
      const v = String(x[k] ?? ''), db = v.split('.')[0];
      if (!dbs.has(db)) errors.push(`跨資料庫對應 ${i + 1}: ${k} "${v}" 開頭的資料庫「${db}」不在 tables 的 database 裡${dbs.size ? `（現有：${[...dbs].join('、')}）` : '：每張表都要填 database，兩個庫的表不能都填成同一個'}`);
    }
  });
  r.tables.forEach((t, i) => {
    const L = `資料表 ${t.id ?? '#' + (i + 1)}`;
    if (!ACCESS.includes(t.access)) errors.push(`${L}: access 只能是 ${ACCESS.join('／')}，收到「${t.access ?? ''}」`);
    for (const id of t.stations || []) if (!ids.has(id)) errors.push(`${L}: stations 的 "${id}" 不是存在的站或主線 id`);
    if (!t.from && !(Array.isArray(t.evidence) && t.evidence.length)) errors.push(`${L}: 沒有 from 時 evidence 必填（Entity／設定檔路徑）`);
    if (!t.from) for (const c of t.columns) if (!String(c.type || '').trim()) errors.push(`${L}: 欄位 "${c.name}" 缺少 type（沒有 from 時必填）`);
    for (const c of t.columns.filter((x) => x.used)) {
      const miss = [!String(c.meaning || '').trim() && 'meaning', t.access !== '讀取' && !String(c.source || '').trim() && 'source'].filter(Boolean);
      if (miss.length) warnings.push(`${L}: 欄位 "${c.name}" 缺少 ${miss.join('、')}`);
    }
  });
}

// 業務規則: rules[] and the steps/columns/data that point at them. Warnings only for 導讀／教學.
function checkRules(guide, root, errors, warnings) {
  const rs = guide.rules;
  if (rs !== undefined && !Array.isArray(rs)) { errors.push('rules 必須是陣列'); return; }
  const deep = guide.depth === '導讀' || guide.depth === '教學';
  const list = (v) => (v == null || v === '' ? [] : [].concat(v));
  const low = (s) => String(s ?? '').toLowerCase();
  const ids = new Set();
  let tables = null; // resolved lazily: only rules with data need them
  (rs || []).forEach((r, i) => {
    const L = `規則 ${r.id ?? '#' + (i + 1)}`;
    if (!String(r.id ?? '').trim()) errors.push(`${L}: 缺少 id`); else if (ids.has(r.id)) errors.push(`${L}: id 重複`);
    ids.add(r.id);
    if (!String(r.rule || '').trim()) errors.push(`${L}: 缺少 rule（用業務的話寫一句）`);
    if (deep && !String(r.why || '').trim()) warnings.push(`${L}: 缺少 why（沒有這條規則會出什麼錯）`);
    const data = list(r.data);
    if (!data.length) return;
    if (!(Array.isArray(guide.tables) && guide.tables.length)) { errors.push(`${L}: data 指到資料表欄位，但沒有 tables：先在 tables 列出這些表與欄位`); return; }
    tables ??= resolveTables(guide, root).tables;
    for (const d of data) {
      const s = String(d), k = s.lastIndexOf('.');
      if (k <= 0 || k === s.length - 1) { errors.push(`${L}: data "${s}" 格式要是 Table.Column`); continue; }
      const tn = low(s.slice(0, k)), cn = low(s.slice(k + 1));
      const t = tables.find((x) => [x.table, x.name, x.entity].some((n) => n != null && low(n) === tn));
      if (!t) errors.push(`${L}: data "${s}" 的表「${s.slice(0, k)}」不在 tables 裡`);
      else if (!t.columns.some((c) => low(c.name) === cn || low(c.prop) === cn)) errors.push(`${L}: data "${s}" 的欄位「${s.slice(k + 1)}」不在 ${t.table || t.name} 的欄位裡`);
    }
  });
  (guide.spines || []).forEach((s, i) => (Array.isArray(s.steps) ? s.steps : []).forEach((st, k) => {
    const l = `主線 ${s.id ?? '#' + (i + 1)}/步 ${k + 1}`;
    for (const id of list(st.rule)) if (!ids.has(id)) errors.push(`${l}: rule "${id}" 不是存在的規則 id`);
    if (deep && String(st.writes || '').trim() && !list(st.rule).length) warnings.push(`${l}: 有 writes 但沒填 rule（這次寫入遵守哪條業務規則）`);
  }));
  (Array.isArray(guide.tables) ? guide.tables : []).forEach((t, i) => (Array.isArray(t.columns) ? t.columns : []).forEach((c) => {
    for (const id of list(c.rule)) if (!ids.has(id)) errors.push(`資料表 ${t.id ?? '#' + (i + 1)}: 欄位 "${c.name}" 的 rule "${id}" 不是存在的規則 id`);
  }));
  // Rules are optional: some changes describe developer support without a business rule.
}

// 資料庫改動: schemaChanges[] lists every schema change and how to apply it. Required when the diff has a migration main file.
function checkSchemaChanges(diff, guide, stationIds, module, errors, warnings) {
  const sc = guide.schemaChanges;
  if (sc !== undefined && !Array.isArray(sc)) { errors.push('schemaChanges 必須是陣列'); return; }
  if (!(sc || []).length) {
    const mig = module ? [] : diff.files.filter((f) => isMigrationMain(f.path));
    if (mig.length) errors.push(`缺 schemaChanges（資料庫改動）：diff 有 migration 主檔 ${mig.map((f) => f.id).join(', ')}，要列出每個 schema 改動、沒套用會怎樣、怎麼套用（寫法見 references/migration.md）`);
    return;
  }
  // every table a migration changes should have a reason: an entry whose table names it
  const named = new Set(sc.map((c) => String(c.table ?? '').toLowerCase()).filter(Boolean));
  const changed = new Set(diff.files.filter((f) => f.schema).flatMap((f) => f.schema.tables.map((t) => t.name)));
  for (const n of changed) if (!named.has(String(n).toLowerCase())) warnings.push(`資料庫改動: migration 改了表 ${n}，但 schemaChanges 沒有一筆的 table 是它（「這次結構變更」看不到原因）`);
  sc.forEach((c, i) => {
    const L = `資料庫改動 ${i + 1}`;
    const miss = ['db', 'change', 'ifMissing', 'how'].filter((k) => !String(c[k] ?? '').trim());
    if (miss.length) errors.push(`${L}: 缺少 ${miss.join('、')}`);
    if (c.station !== undefined && c.station !== '' && !stationIds.has(c.station)) errors.push(`${L}: station "${c.station}" 不存在`);
  });
}

// opts.draft: stations not written yet are warnings instead of errors, so the step-3.5 preview
// (only 功能總覽 filled) can build; the report then carries a 草稿 banner. A finished build must not have them.
export function check(diff, guide, dir, root = rootOf(dir), opts = {}) {
  const errors = [], warnings = [], unwritten = [];
  const module = diff.source?.mode === 'module';
  checkDiagramFiles(guide, dir, errors);
  checkDiagramSize(guide, warnings);
  const wholeFile = new Set(), hunkSet = new Set();
  const gfiles = guide.files || {};

  for (const u of units(guide)) {
    let hasCode = false;
    for (const ref of u.s.hunks || []) {
      const r = resolveRef(diff, ref);
      if (!r) { errors.push(`${u.label}: 未知的 hunk/檔案參照 "${ref}"`); continue; }
      if (!r.file.generated) hasCode = true;
      if (r.hunk) hunkSet.add(r.hunk.id); else wholeFile.add(r.file.id);
    }
    const notes = u.s.notes || [];
    for (const n of notes) {
      errors.push(...noteErrors(diff, u.label, n));
      if (n.tier !== undefined && !TIERS.includes(n.tier)) errors.push(`${u.label}: note 的 tier "${n.tier}" 不合法（只能是 core／detail）`);
    }
    if (u.kind === 'station') {
      if (!u.s.purpose) warnings.push(`${u.label}: 缺少 purpose`);
      if (!u.s.status) warnings.push(`${u.label}: 缺少 status`);
      if (u.s.chain !== undefined && typeof u.s.chain !== 'string') errors.push(`${u.label}: chain 必須是字串`);
      if (u.s.change && !['ADDED', 'MODIFIED', 'REMOVED'].includes(u.s.change)) errors.push(`${u.label}: change 只能是 ADDED／MODIFIED／REMOVED，收到「${String(u.s.change).slice(0, 30)}」${diff.source?.mode === 'module' ? '；模組模式不填 change' : ''}`);
      const core = notes.filter((n) => (n.tier || 'core') === 'core');
      if (guide.depth !== '概覽' && hasCode && !notes.length && !(u.s.callouts || []).length) {
        unwritten.push(u.label);
        (opts.draft ? warnings : errors).push(`${u.label}: 還沒寫（有程式${module ? '' : '變更'}但沒有任何行註解或 callout）。${guide.depth || '導讀'}等級每一站都要寫完才能 build；預覽功能總覽用 build --draft（寫法見 skill 的 references/station.md）`);
      }
      else if (guide.depth !== '概覽' && hasCode && notes.length && !core.length && !(u.s.callouts || []).length) warnings.push(`${u.label}: 只有 detail 註解、沒有 core：「整體」檢視看不到這站${module ? '在做什麼' : '改了什麼'}`);
      // Module mode: 只看重點 folds every block without a note, so each cited block needs one note inside it.
      if (module && (guide.depth === '導讀' || guide.depth === '教學')) {
        for (const h of citedHunks(diff, guide, u.s)) if (!notes.some((n) => noteIn(diff, n, h))) warnings.push(`${u.label}: 引用了 ${h.id} 但沒有註解，只看重點時整段會被折起來`);
      }
      if (guide.depth === '概覽' && notes.some((n) => n.tier === 'detail')) warnings.push(`${u.label}: depth 是「概覽」卻有 detail 註解`);
      const files = new Set((u.s.hunks || []).map((ref) => resolveRef(diff, ref)?.file.id).filter(Boolean));
      if ((guide.depth === '導讀' || guide.depth === '教學') && files.size >= 2 && !String(u.s.chain || '').trim()) warnings.push(`${u.label}: 跨 ${files.size} 個檔案但沒有 chain（呼叫鏈，寫法見 skill 的 references/station.md）`);
      const nh = (u.s.hunks || []).length;
      // over 12 blocks is an error (module mode excepted: a long file is cut into many blocks there); 9-12 only warns
      if (nh > MAX_BLOCKS && guide.depth !== '概覽' && !module) errors.push(`${u.label}: 引用 ${nh} 個區塊，超過 ${MAX_BLOCKS} 個，一站講不完：依讀者的問題拆成子站（parent），一個子站約 3～8 個區塊`);
      else if (nh > 8) warnings.push(`${u.label}: 引用 ${nh} 個區塊，超過 8 個：一個子站約 3～8 個區塊，考慮依讀者的問題拆成子站（parent）`);
      const wording = wordingProblem(u.s);
      if (wording) warnings.push(`${u.label}: 用字偏難讀：${wording}（寫法見 skill 的 references/writing.md）`);
      // S2: a station whose code saves to the database must say where in its chain ("⇒ 寫入 <表>")
      if (u.s.chain && !String(u.s.chain).includes('⇒') && (u.s.hunks || []).some((ref) => savesData(diff, ref))) warnings.push(`${u.label}: 程式有 SaveChanges，但 chain 沒有任何「⇒ 寫入 <表名>」`);
    }
  }
  for (const sc of guide.scenarios || []) {
    const n = (sc.stations || []).filter((s) => !s.parent).length;
    if (n > 7) warnings.push(`情境 ${sc.id}: 主站數 ${n} > 7`);
    const subs = new Map();
    for (const s of sc.stations || []) if (s.parent) subs.set(s.parent, (subs.get(s.parent) || 0) + 1);
    for (const [p, k] of subs) if (k > 4) warnings.push(`主站 ${p} 有 ${k} 個子站，超過 4 個會失去主線，考慮合併`);
  }
  if (guide.depth !== undefined && !DEPTHS.includes(guide.depth)) errors.push(`depth: 只能是 概覽／導讀／教學，收到「${guide.depth}」`);
  if (guide.depth === '教學' && !(guide.logic || []).length) warnings.push('depth 是「教學」但沒有 logic：核心方法要寫邏輯導讀；這次修改沒有含決策或轉換的方法時可以忽略（寫法見 skill 的 references/logic.md）');
  const stationIds = new Set(units(guide).filter((u) => u.kind === 'station').map((u) => u.s.id));
  const feats = guide.features;
  if (feats !== undefined && !Array.isArray(feats)) errors.push('features 必須是陣列');
  else if (feats?.length) {
    const used = new Set();
    feats.forEach((f, i) => {
      const label = `功能 ${i + 1}`;
      if (!String(f.title || '').trim()) errors.push(`${label}: 缺少 title`);
      if (!String(f.what || '').trim()) warnings.push(`${label}: 缺少 what（使用者能做什麼）`);
      if (!String(f.why || '').trim()) warnings.push(`${label}: 缺少 why（為什麼要做）`);
      for (const id of f.rules || []) if (!(guide.rules || []).some((r) => r.id === id)) errors.push(`${label}: rule "${id}" 不是存在的規則 id`);
      if (f.status !== undefined && !['done', 'unverified', 'gap'].includes(f.status)) errors.push(`${label}: status "${f.status}" 不合法（只能是 done／unverified／gap）`);
      for (const id of f.stations || []) { if (!stationIds.has(id)) errors.push(`${label}: station "${id}" 不存在`); used.add(id); }
    });
    const sts = units(guide).filter((u) => u.kind === 'station');
    for (const u of sts) if (u.s.parent && used.has(u.s.id)) used.add(u.s.parent); // a feature pointing at a sub-station covers its parent
    const tops = sts.filter((u) => !u.s.parent).map((u) => u.s.id);
    for (const id of tops) if (!used.has(id)) warnings.push(`站 ${id}: 沒有被任何功能（features）引用：可能是多出來的站，也可能是功能清單漏了`);
  } else if (guide.depth === '導讀' || guide.depth === '教學') warnings.push('缺少 features（功能總覽）：讀者看 code 前無法先確認功能有沒有缺');
  checkSpines(diff, guide, stationIds, errors, warnings);
  checkTables(guide, root, errors, warnings);
  checkRules(guide, root, errors, warnings);
  checkSchemaChanges(diff, guide, stationIds, module, errors, warnings);
  const logicIds = new Set();
  for (const [li, lg] of (guide.logic || []).entries()) {
    const id = lg.id ?? `#${li + 1}`;
    if (logicIds.has(lg.id)) errors.push(`邏輯 ${id}: id 重複`);
    logicIds.add(lg.id);
    if (!stationIds.has(lg.station)) errors.push(`邏輯 ${id}: station "${lg.station}" 不存在`);
    if (!String(lg.question || '').trim()) errors.push(`邏輯 ${id}: 缺少 question`);
    const steps = Array.isArray(lg.steps) ? lg.steps : [];
    if (!steps.length) errors.push(`邏輯 ${id}: steps 不可為空`);
    if (steps.length > 8) warnings.push(`邏輯 ${id}: ${steps.length} 步 > 8，考慮拆成兩題`);
    steps.forEach((st, i) => {
      const label = `邏輯 ${id}/步 ${i + 1}`;
      if (!st.hunk) errors.push(`${label}: 缺少 hunk（每一步都要指向程式碼）`);
      else errors.push(...noteErrors(diff, label, st));
      if (!String(st.text || '').trim()) warnings.push(`${label}: 缺少 text`);
    });
  }
  for (const [k, globs] of Object.entries(guide.kinds || {})) {
    if (!KINDS.includes(k)) errors.push(`kinds 的類別 "${k}" 不合法（只能是 ${KINDS.slice(0, 4).join('／')}）`);
    else if (!Array.isArray(globs)) errors.push(`kinds["${k}"] 必須是 glob 陣列`);
  }
  for (const p of Object.keys(gfiles)) {
    if (!diff.files.some((f) => f.path === p)) warnings.push(`files["${p}"] 不在 diff 中`);
    const ro = gfiles[p].role;
    if (ro !== undefined && ro !== '' && !ROLES.includes(ro) && !OLD_ROLES.includes(ro)) errors.push(`files["${p}"].role "${ro}" 不合法（只能是 ${ROLES.join('／')}）`);
    const k = gfiles[p].kind;
    if (k !== undefined && !KINDS.includes(k)) errors.push(`files["${p}"].kind "${k}" 不合法（只能是 ${KINDS.slice(0, 4).join('／')}）`);
  }

  const noPurpose = [];
  for (const f of diff.files) {
    const g = gfiles[f.path] || {};
    for (const h of g.skipHunks || []) if (!f.hunks.some((x) => x.id === h)) errors.push(`${f.path}: skipHunks 含未知 hunk "${h}"`);
    for (const [i, m] of (g.mapping || []).entries()) {
      for (const k of ['from', 'to']) if (!seeOk(diff, m[k])) errors.push(`${f.path}: mapping[${i}].${k} "${m[k]}" 目標不存在（格式 hunkId:line）`);
    }
    const skipped = !!(g.skip && g.skip.trim());
    const any = wholeFile.has(f.id) || f.hunks.some((h) => hunkSet.has(h.id));
    if (!skipped && !any) {
      if (f.hunks.length === 0 || !f.hunks.every((h) => (g.skipHunks || []).includes(h.id))) {
        errors.push(`${f.id} ${f.path}: 未被任何站/機制涵蓋（引用它，或在 files 填 skip 原因）`);
      }
    } else if (!skipped && !wholeFile.has(f.id)) {
      const rest = f.hunks.filter((h) => !hunkSet.has(h.id) && !(g.skipHunks || []).includes(h.id));
      if (rest.length) errors.push(`${f.id} ${f.path}: 只引用部分 hunk，其餘未涵蓋：${rest.map((h) => h.id).join(', ')}（引用或列入 skipHunks）`);
    }
    if ((f.generated || f.large) && !(g.summary && g.summary.trim())) errors.push(`${f.id} ${f.path}: ${f.generated ? '產生檔' : module ? '大檔案' : '大修改'}缺少 files.summary`);
    if ((guide.depth === '導讀' || guide.depth === '教學') && !f.generated && !skipped && f.status !== 'deleted' && !String(g.purpose || '').trim()) noPurpose.push(f);
    if (f.generated && !skipped && !(g.explain && g.explain.trim())) errors.push(`${f.id} ${f.path}: 產生檔缺少 files.explain（用白話解釋產生碼語法，寫法見 skill 的 references/migration.md）`);
  }
  // one line for all of them: 290 identical warnings buried every other warning
  if (noPurpose.length) warnings.push(`${noPurpose.length} 個檔案缺少 files.purpose（這個檔案是什麼、為了什麼存在，顯示在側窗與依檔案頂部；寫法見 skill 的 references/station.md）：${noPurpose.slice(0, 5).map((f) => f.id).join('、')}${noPurpose.length > 5 ? ' …' : ''}`);
  return { errors, warnings, unwritten };
}

const MAX_BLOCKS = 12;

// Plain-language check for one station, from the notes and the `did` line. A rule of thumb, not a reader test: it flags
// stations whose sentences run long or whose `did` is a list of class names. Returns a short reason or ''.
export function wordingProblem(s) {
  const sents = (s.notes || []).flatMap((n) => String(n.text || '').split(/[。！？\n]/)).map((x) => x.trim()).filter(Boolean);
  const out = [];
  const long = sents.filter((x) => x.length > 60).length;
  if (sents.length >= 5 && long / sents.length >= 0.3) out.push(`${sents.length} 句裡 ${long} 句超過 60 字，拆短或用「因為…所以…」接起來`);
  const names = (String(s.did || '').match(/`[^`]+`/g) || []).length;
  if (names > 4) out.push(`did 列了 ${names} 個程式名稱，改寫成讀者看得到的結果，名稱留給註解`);
  return out.join('；');
}

export function report({ errors, warnings }) {
  const out = [];
  for (const e of errors) out.push('錯誤: ' + e);
  for (const w of warnings) out.push('警告: ' + w);
  out.push(`${errors.length} 個錯誤、${warnings.length} 個警告`);
  return out.join('\n');
}
