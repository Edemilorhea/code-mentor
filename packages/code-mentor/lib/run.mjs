import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collect, table, loadWork, show, WORK } from './collect.mjs';
import { check, report, rootOf } from './check.mjs';
import { tryGit } from './git.mjs';
import { buildHtml } from './build-html.mjs';
import { buildMd } from './build-md.mjs';

export function runCollect(opts, cwd) {
  const { diff, dir, created, reused, legacy, delta } = collect(opts, cwd);
  const src = diff.source || {};
  const out = src.mode === 'module'
    ? [`模組 ${src.paths.join(', ') || '（只取 MR 變更檔）'}${src.mrs ? `　MR ${src.mrs.map((m) => '!' + m.iid).join(', ')}` : ''}　內容來源 ${src.at || '工作目錄'}　${diff.files.length} 個檔案${diff.uncommitted ? '（含未 commit 的修改）' : ''}\n`, table(diff)]
    : [`基準 ${diff.base}　merge-base ${diff.baseline} → ${diff.target}　${diff.files.length} 個檔案${src.mr ? `　MR !${src.mr.iid} ${src.mr.title || ''}` : ''}\n`, table(diff)];
  if (src.mr?.merged) out.splice(1, 0, `MR !${src.mr.iid} 已合併：範圍取自 GitLab 記錄的起點（diff_refs.base_sha）`);
  if (diff.missing?.length) out.push(`\n${diff.missing.length} 個檔案在 ${src.at || '工作目錄'} 已不存在，沒有收錄：`, ...diff.missing);
  if (diff.ignored.length > 0) {
    out.push(`\n已排除 ${diff.ignored.length} 個符合 .gitignore 的檔案（加 --include-ignored 可保留）：`);
    for (const p of diff.ignored.slice(0, 10)) out.push(p);
    if (diff.ignored.length > 10) out.push(`…還有 ${diff.ignored.length - 10} 個`);
  }
  out.push(`\n工作資料夾：${dir}`);
  out.push(reused ? '沿用這個來源既有的資料夾：diff.json 已更新，build 會覆蓋報告（要另開新副本請加 --new）' : '已建立新的資料夾');
  out.push(created ? '已建立 guide.json 骨架（內容是空的，不必讀；規劃時直接覆寫）' : 'guide.json 已存在，沿用（要整份重做時直接覆寫，不必先讀它）');
  if (delta) out.push(deltaText(delta, diff.files.length));
  if (legacy) out.push(`注意：${path.join(WORK, 'guide.json')} 是舊版位置，已不再使用；請改寫上面工作資料夾裡的 guide.json`);
  return { text: out.join('\n'), ok: true };
}

// What changed since the previous collect, for the update mode of the skill.
function deltaText(d, total) {
  const n = d.added.length + d.changed.length + d.removed.length;
  const out = [`\n和上次 collect 比較（共 ${total} 個檔案）：新增 ${d.added.length}、內容有改 ${d.changed.length}、移除 ${d.removed.length}、只改格式 ${d.format.length}、只有行號移動 ${d.moved.length}`];
  const list = (t, ps) => { if (ps.length) out.push(t + '：', ...ps.map((p) => '  ' + p)); };
  list('新增', d.added); list('內容有改', d.changed); list('移除', d.removed); list('只改格式', d.format);
  if (d.moved.length) out.push(`只有行號移動的 ${d.moved.length} 個檔案，註解行號已自動跟著移動`);
  if (d.n) out.push(`guide.json 已更新 ${d.n} 個參照到新的檔案 id 與行號（移除檔的參照改成 gone:…，check 會指出來）`);
  if (!n && !d.format.length && !d.moved.length) out.push('沒有任何檔案變動');
  if (n * 2 > total) out.push('變動超過一半：先問使用者要不要重做導讀');
  return out.join('\n');
}

export function runShow(ref, cwd, dir) {
  if (!ref) throw new Error('用法：code-mentor show <fileId|hunkId|path>');
  return { text: show(loadWork(cwd, dir).diff, ref), ok: true };
}

// Project root for guide.tables paths (from.snapshot, evidence): the repo that holds the work folder.
const rootFor = (w, cwd) => rootOf(w.dir) || tryGit(['rev-parse', '--show-toplevel'], cwd) || undefined;

export function runCheck(cwd, dir, stations) {
  const w = loadWork(cwd, dir);
  const r = check(w.diff, w.guide, w.dir, rootFor(w, cwd));
  r.errors.unshift(...w.stationIssues.map((m) => `站檔 ${m}`));
  const ids = String(stations || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return { text: `工作資料夾：${w.dir}\n${report(r)}`, ok: r.errors.length === 0 };
  // --stations: only the messages about these stations (a writer must not read the other groups' "not written yet")
  const mine = forStations(w, ids);
  const f = { errors: r.errors.filter(mine), warnings: r.warnings.filter(mine) };
  return { text: `工作資料夾：${w.dir}\n只列站 ${ids.join(', ')} 的訊息（全部共 ${r.errors.length} 個錯誤、${r.warnings.length} 個警告）\n${report(f)}`, ok: f.errors.length === 0 };
}

// A message belongs to the stations when it names one of them ("站 s1:", "stations/s1.json") or one of the files they cite.
function forStations(w, ids) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sts = (w.guide.scenarios || []).flatMap((sc) => sc.stations || []).filter((s) => ids.includes(s.id));
  const files = [...new Set(sts.flatMap((s) => s.hunks || []).map((h) => String(h).split('#')[0]))];
  const re = new RegExp(`(站 (${ids.map(esc).join('|')})(?![\\w-])|stations/(${ids.map(esc).join('|')})\\.json${files.length ? `|(^|[\\s:])(${files.map(esc).join('|')})(?![\\w#])` : ''})`);
  return (m) => re.test(m);
}

export function runBuild(opts, cwd) {
  const w = loadWork(cwd, opts.dir);
  const root = rootFor(w, cwd);
  const r = check(w.diff, w.guide, w.dir, root, { draft: !!opts.draft });
  r.errors.unshift(...w.stationIssues.map((m) => `站檔 ${m}`));
  const out = [`工作資料夾：${w.dir}`];
  if (r.errors.length || r.warnings.length) out.push(report(r));
  if (r.errors.length && !opts.force) {
    out.push('check 有錯誤，中止 build（可用 --force 強制）');
    return { text: out.join('\n'), ok: false };
  }
  // draft: the page says how many stations are still unwritten, so a preview never looks like a finished report
  const draft = opts.draft ? r.unwritten.length : 0;
  if (draft) out.push(`草稿：${draft} 站還沒寫。寫完後不加 --draft 再 build 一次`);
  const dir = opts.out ? path.resolve(cwd, opts.out) : w.dir;
  fs.mkdirSync(dir, { recursive: true });
  // the 看不懂 button copies this so a new chat session edits this report, not whatever .code-mentor/current points at
  const abs = w.dir.replace(/\\/g, '/'), at = abs.lastIndexOf('.code-mentor/');
  fs.writeFileSync(path.join(dir, 'index.html'), buildHtml(w.diff, w.guide, { workDir: at >= 0 ? abs.slice(at) : abs, root, draft }));
  fs.writeFileSync(path.join(dir, 'guide.md'), buildMd(w.diff, w.guide, { root, draft }));
  // file:// links: a terminal makes them clickable, a plain path is not
  for (const f of ['index.html', 'guide.md']) out.push(pathToFileURL(path.join(dir, f)).href);
  return { text: out.join('\n'), ok: true };
}
