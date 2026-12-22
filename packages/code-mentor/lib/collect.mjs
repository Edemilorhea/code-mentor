import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { git, tryGit } from './git.mjs';
import { parseDiff, addedFile, moduleFile, finalize } from './diff.mjs';
import { parseMigration, isMigrationPath } from './efmigration.mjs';
import { diffDelta, remapGuide } from './delta.mjs';
import { mergeStations, remapStations } from './stations.mjs';

export const WORK = '.code-mentor';
export const DOCS = path.join(WORK, 'output', 'docs');
const CURRENT = path.join(WORK, 'current');
const MAX_CONTENT_LINES = 6000;

// One folder per source (branch / MR / range): <slug>-<hash6>[-N]. hash6 comes from the raw key, so keys that slug alike stay apart.
function slotBase(key) {
  const slug = key.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'x';
  return `${slug}-${createHash('sha1').update(key).digest('hex').slice(0, 6)}`;
}

// Latest existing copy of this source (or the base name); fresh: the next -N copy.
function pickSlot(docs, base, fresh) {
  const re = new RegExp(`^${base.replace(/[.]/g, '\\.')}(?:-(\\d+))?$`);
  const nums = (fs.existsSync(docs) ? fs.readdirSync(docs) : [])
    .map((n) => re.exec(n)).filter(Boolean).map((m) => (m[1] ? Number(m[1]) : 1));
  if (!nums.length) return { name: base, reused: false };
  const max = Math.max(...nums);
  if (fresh) return { name: `${base}-${max + 1}`, reused: false };
  return { name: max === 1 ? base : `${base}-${max}`, reused: true };
}

// Work folder for show/check/build/serve: an explicit dir, else the one the last collect recorded in .code-mentor/current.
export function workDir(cwd, dir) {
  if (dir) return path.resolve(cwd, dir);
  const p = path.join(cwd, CURRENT);
  if (!fs.existsSync(p)) throw new Error(`找不到 ${CURRENT}，請先執行 code-mentor collect`);
  const name = fs.readFileSync(p, 'utf8').trim();
  const d = path.join(cwd, DOCS, name);
  if (!name || path.basename(name) !== name || name === '..' || !fs.existsSync(d)) throw new Error(`${CURRENT} 指向的資料夾無效（${name}），請重新執行 code-mentor collect`);
  return d;
}

const refExists = (c, cwd) => !!tryGit(['rev-parse', '--verify', '--quiet', c + '^{commit}'], cwd);

// Used only for MR target fallback; branch comparisons require creation provenance.
export function detectBase(cwd) {
  const head = tryGit(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], cwd);
  const cands = [head && head.replace('refs/remotes/', ''), 'main', 'master', 'develop', 'origin/main', 'origin/master', 'origin/develop'].filter(Boolean);
  return cands.find((c) => refExists(c, cwd)) || null;
}

function createdBase(cwd, branch) {
  if (branch === 'HEAD') return null;
  const created = tryGit(['reflog', 'show', '--date=unix', '--format=%H%x09%gs%x09%gd', `refs/heads/${branch}`], cwd) || '';
  const match = /^([0-9a-f]+)\tbranch: Created from (.+)\t.+@\{(\d+)\}$/m.exec(created);
  let ref = match?.[2];
  if (ref === 'HEAD') {
    const checkout = tryGit(['reflog', 'show', '--date=unix', '--format=%H%x09%gs%x09%gd', 'HEAD'], cwd) || '';
    const entries = checkout.split('\n').map((line) => line.split('\t')).filter(([hash, subject, selector]) => hash === match[1] && subject?.endsWith(` to ${branch}`) && Math.abs(Number(selector?.match(/@\{(\d+)\}$/)?.[1]) - Number(match[3])) <= 2);
    if (entries.length !== 1) return null;
    ref = /^checkout: moving from (.+) to /.exec(entries[0][1])?.[1];
  }
  if (!ref || ref === 'HEAD' || ref === branch || /^[0-9a-f]{7,40}$/i.test(ref) || !refExists(ref, cwd)) return null;
  return ref;
}

// Run an optional CLI (glab/gh); null when missing or failing.
function cli(cmd, args, cwd) {
  try { return execFileSync(cmd, args, { windowsHide: true, cwd, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}

function mrMeta(iid, cwd) {
  const gl = cli('glab', ['mr', 'view', String(iid), '--output', 'json'], cwd);
  if (gl) try { const j = JSON.parse(gl); return { title: j.title, description: j.description, url: j.web_url, author: j.author?.username, target: j.target_branch, state: j.state, sha: j.sha, baseSha: j.diff_refs?.base_sha }; } catch { /* fall through */ }
  const gh = cli('gh', ['pr', 'view', String(iid), '--json', 'baseRefName,title,body,url,author'], cwd);
  if (gh) try { const j = JSON.parse(gh); return { title: j.title, description: j.body, url: j.url, author: j.author?.login, target: j.baseRefName }; } catch { /* fall through */ }
  return {};
}

function fetchMr(remote, iid, cwd) {
  const local = `refs/code-mentor/mr-${iid}`;
  const errs = [];
  for (const src of [`merge-requests/${iid}/head`, `pull/${iid}/head`]) {
    try { git(['fetch', remote, `+${src}:${local}`], cwd); return local; } catch (e) { errs.push(e.stderr?.toString().trim() || e.message); }
  }
  throw new Error(`無法取得 MR/PR !${iid}（remote ${remote}）：\n${errs.join('\n')}`);
}

// Fetch the MR's target branch (or fall back to the default branch); returns the ref to compare against.
function mrTarget(opts, mr, remote, cwd) {
  const tb = opts.target || mr.target;
  if (tb) {
    try { git(['fetch', remote, `+refs/heads/${tb}:refs/remotes/${remote}/${tb}`], cwd); } catch (e) { throw new Error(`無法 fetch ${remote}/${tb}：${e.stderr?.toString().trim() || e.message}`); }
    mr.target = tb;
    return `${remote}/${tb}`;
  }
  const tref = detectBase(cwd);
  if (!tref) throw new Error('找不到目標分支，請加 --target <branch>');
  mr.target = tref;
  return tref;
}

// One MR/PR resolved to refs. After a merge commit the head is inside the target, so merge-base(target, head) is the head and the diff is empty;
// the pre-merge start survives in the forge's record (GitLab diff_refs.base_sha), so a merged MR starts there unless --target names another branch.
function mrRange(opts, mr, meta, remote, cwd) {
  const base = mrTarget(opts, mr, remote, cwd); // target first: it brings a merge-committed head along even when the MR ref is gone from the remote
  const merged = meta.state === 'merged';
  let head;
  try { head = fetchMr(remote, mr.iid, cwd); } catch (e) { if (!merged || !meta.sha || !refExists(meta.sha, cwd)) throw e; head = meta.sha; }
  const recorded = merged && (!opts.target || opts.target === meta.target) && meta.baseSha && refExists(meta.baseSha, cwd) ? meta.baseSha : null;
  if (recorded) mr.merged = true;
  return { base, head, mb: tryGit(['merge-base', recorded || base, head], cwd) };
}

function emptyMrMessage(iid, base, mb, head, state, cwd) {
  const headSha = tryGit(['rev-parse', head], cwd) || head;
  return [
    `MR !${iid} 沒有可比對的修改，沒有寫入任何檔案。`,
    mb === headSha ? `- 目標 ${base}，merge-base 與 MR head 相同（${mb.slice(0, 10)}）：MR 的 commit 都已經在目標分支裡`
      : `- 目標 ${base}，merge-base ${mb.slice(0, 10)} 與 MR head ${headSha.slice(0, 10)} 不同，但內容沒有差異`,
    `- MR 狀態：${state || '查不到（glab 未安裝、未登入，或不是 GitLab）'}`,
    '已合併的 MR 要靠 GitLab 記錄的起點（diff_refs.base_sha）才能還原範圍。請確認 glab 已登入後重試',
  ].join('\n');
}

// Facts for a branch whose diff is empty; the caller of collect picks the range, so nothing is chosen here.
function mergedMrLines(branch, cwd) {
  let list = [];
  if (branch !== 'HEAD') try { list = JSON.parse(cli('glab', ['mr', 'list', '--merged', '--source-branch', branch, '--output', 'json'], cwd) || '[]'); } catch { /* not JSON: same as none */ }
  if (!Array.isArray(list) || !list.length) return [
    '查不到這個分支已合併的 MR（glab 未安裝、未登入、不是 GitLab、目前是 detached HEAD，或這個分支沒有 MR）。',
    '可用的指令：',
    '  知道 MR 編號時：code-mentor collect --mr <iid>',
    '  指定合併前的起點：code-mentor collect --base <合併前的 SHA>',
  ];
  const head = tryGit(['rev-parse', 'HEAD'], cwd);
  return [
    '這個分支已合併的 MR：',
    ...list.slice(0, 10).map((m) => `  !${m.iid}  ${String(m.merged_at || '').slice(0, 10)}  → ${m.target_branch}  head ${String(m.sha || '').slice(0, 10)}${m.sha === head ? '（等於目前 HEAD）' : ''}  起點 ${mrMeta(m.iid, cwd).baseSha?.slice(0, 10) || '查不到'}  ${m.title}`),
    '可用的指令：',
    '  導讀其中一個 MR：code-mentor collect --mr <iid>',
    '  多個 MR 合起來看整個功能：code-mentor collect --module-mr <iid,iid>',
    '  沿用這個分支原本的報告資料夾：code-mentor collect --base <起點 SHA>',
  ];
}

const zList = (s) => (s || '').split('\0').filter(Boolean);
const logLines = (out) => (out || '').split('\n').filter(Boolean).map((l) => { const [h, ...s] = l.split('\t'); return { hash: h, subject: s.join('\t') }; });

// Module mode: every current file under the given paths (and/or changed by the given MRs), read whole.
function collectModule(opts, cwd, root, branch) {
  if (opts.mr || opts.range || opts.base) throw new Error('--module／--module-mr 不可與 --mr、--range、--base 並用');
  const paths = String(opts.module || '').split(',').map((p) => p.trim().replace(/\\/g, '/')).filter(Boolean);
  const iids = String(opts['module-mr'] || '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean);
  if (opts['module-mr'] && !iids.length) throw new Error('--module-mr 需要數字 iid，用逗號分隔');
  if (!paths.length && !iids.length) throw new Error('--module 需要路徑或 pathspec，用逗號分隔');
  const remote = opts.remote || 'origin';

  const mrs = [], changed = new Set(), commits = [];
  for (const iid of iids) {
    const meta = mrMeta(iid, cwd);
    const mr = { iid: +iid, title: meta.title, url: meta.url, author: meta.author, target: meta.target };
    const { base, head, mb } = mrRange(opts, mr, meta, remote, cwd);
    if (!mb) throw new Error(`${base} 與 MR !${iid} 沒有共同祖先`);
    mr.head = (tryGit(['rev-parse', head], cwd) || head).slice(0, 10);
    const names = zList(git(['diff', '--name-only', '-z', mb, head], cwd));
    if (!names.length) throw new Error(`${emptyMrMessage(iid, base, mb, head, meta.state, cwd)}。`);
    for (const p of names) changed.add(p);
    commits.push(...logLines(tryGit(['log', '--format=%h%x09%s', `${mb}..${head}`], cwd)));
    mrs.push(mr);
  }
  // Content source: --at, else the last MR's head, else the working tree.
  const at = opts.at || (mrs.length ? mrs[mrs.length - 1].head : null);
  if (at && !refExists(at, cwd)) throw new Error(`找不到 --at：${at}`);

  let listed = [], ignored = [], uncommitted = false;
  if (paths.length) {
    if (at) listed = zList(git(['ls-tree', '-r', '-z', '--name-only', '--full-name', at, '--', ...paths], cwd));
    else {
      listed = zList(git(['ls-files', '-z', '--full-name', '--cached', '--others', '--exclude-standard', '--', ...paths], cwd));
      const ign = ['ls-files', '-z', '--full-name', '--others', '--ignored', '--exclude-standard'];
      if (opts['include-ignored']) listed.push(...zList(git([...ign, '--', ...paths], cwd)));
      else ignored = zList(tryGit([...ign, '--directory', '--', ...paths], cwd));
      uncommitted = !!tryGit(['status', '--porcelain', '--', ...paths], cwd);
    }
  }
  const all = [...new Set([...listed, ...changed])].sort();
  const files = [], missing = [];
  for (const p of all) {
    let c;
    try {
      c = at ? git(['show', `${at}:${p}`], cwd) : fs.readFileSync(path.join(root, p), 'utf8');
    } catch { missing.push(p); continue; }
    files.push(moduleFile(p, c.includes('\0') ? null : c));
  }
  if (!files.length) throw new Error(`模組範圍內沒有任何檔案（${[...paths, ...iids.map((i) => '!' + i)].join(', ')}${at ? ` @${at}` : ''}）`);
  finalize(files);
  for (const f of files) f.large = f.loc > 400;
  for (const f of files) {
    if (!isMigrationPath(f.path) || f.binary) continue;
    try { const s = parseMigration(f.content.join('\n')); if (s) f.schema = s; } catch { /* unparseable: ignore */ }
  }
  if (paths.length) commits.push(...logLines(tryGit(['log', '--format=%h%x09%s', '-n', '50', at || 'HEAD', '--', ...paths], cwd)));
  const seen = new Set();
  const uniq = commits.filter((c) => !seen.has(c.hash) && seen.add(c.hash));

  const key = ['module', ...(paths.length ? [[...paths].sort().join('+')] : []), ...(iids.length ? [`mr${iids.join('-')}`] : [])].join('-') + (opts.at ? `@${opts.at}` : '');
  const diff = {
    base: null, baseline: '', target: '模組', range: null, branch,
    source: { mode: 'module', paths, at, ...(mrs.length ? { mrs } : {}) },
    uncommitted, date: new Date().toISOString().slice(0, 10), commits: uniq, files, ignored,
    ...(missing.length ? { missing } : {}),
  };
  return save(opts, cwd, key, diff, null);
}

export function collect(opts, cwd = process.cwd()) {
  const top = tryGit(['rev-parse', '--show-toplevel'], cwd);
  if (!top) throw new Error('不在 git repo 內');
  const root = path.resolve(top);
  if (opts.module || opts['module-mr']) return collectModule(opts, cwd, root, tryGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) || 'HEAD');

  const flags = ['-M', '--no-color', '--no-textconv', '-U3', ...(opts['keep-cr'] ? [] : ['--ignore-cr-at-eol'])];
  const branch = tryGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) || 'HEAD';
  let mode, base, headRef = 'HEAD', mb, target, uncommitted = false, text, untracked = [], mr = null, mrState;

  if (opts.mr) {
    mode = 'mr';
    const iid = String(opts.mr).replace(/\D/g, '');
    if (!iid) throw new Error('--mr 需要數字 iid');
    const remote = opts.remote || 'origin';
    const meta = mrMeta(iid, cwd);
    const { state, sha, baseSha, ...info } = meta;
    mr = { iid: +iid, ...info };
    mrState = state;
    ({ base, head: headRef, mb } = mrRange(opts, mr, meta, remote, cwd));
    if (!mb) throw new Error(`${base} 與 MR 沒有共同祖先`);
    target = `MR !${iid}`;
    text = git(['diff', ...flags, mb, headRef], cwd);
  } else if (opts.range) {
    mode = 'range';
    const [a, b] = opts.range.split('..');
    if (!a || !b) throw new Error('--range 格式需為 a..b');
    base = a; headRef = b; mb = tryGit(['rev-parse', a], cwd) || a; target = `range ${opts.range}`;
    text = git(['diff', ...flags, `${a}..${b}`], cwd);
  } else {
    mode = 'branch';
    base = opts.base || createdBase(cwd, branch);
    if (!base || !refExists(base, cwd)) throw new Error(opts.base ? `找不到 base：${opts.base}` : '無法從本機 reflog 確認此分支的建立基準（reflog 可能已過期或證據不明確），請用 --base <ref> 指定。');
    mb = tryGit(['merge-base', base, 'HEAD'], cwd);
    if (!mb) throw new Error(`${base} 與 HEAD 沒有共同祖先`);
    const same = branch === base.replace(/^origin\//, '');
    if (same) throw new Error(`目前就在基準分支（${branch}），沒有可比較的分支。請切換到其他分支，或用 --mr <iid> 導讀某個 MR。`);
    target = '工作目錄';
    if (opts['no-worktree']) { target = 'HEAD'; text = git(['diff', ...flags, mb, 'HEAD'], cwd); }
    else {
      text = git(['diff', ...flags, mb], cwd);
      uncommitted = !!tryGit(['status', '--porcelain'], cwd);
      untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], cwd).split('\0').filter(Boolean);
    }
  }
  const remote = opts.remote || 'origin';
  const key = mode === 'mr' ? (remote === 'origin' ? `mr-${mr.iid}` : `mr-${remote}-${mr.iid}`)
    : mode === 'range' ? `range-${branch === 'HEAD' ? opts.range : opts.range.replace(/\bHEAD\b/g, branch)}`
    : branch === 'HEAD' ? `detached-${tryGit(['rev-parse', '--short', 'HEAD'], cwd)}` : branch;

  let files = parseDiff(text);
  for (const p of untracked) {
    try {
      const buf = fs.readFileSync(path.join(root, p));
      if (buf.includes(0)) continue; // skip binaries
      files.push(addedFile(p, buf.toString('utf8')));
    } catch { /* unreadable: skip */ }
  }
  // An empty diff stops here, before save(): an empty report would also turn an existing guide's references into gone:.
  if (!files.length) {
    if (mode === 'range') throw new Error(`range ${opts.range} 沒有差異，沒有寫入任何檔案。`);
    if (mode === 'mr') throw new Error(`${emptyMrMessage(mr.iid, base, mb, headRef, mrState, cwd)}，或指定範圍：code-mentor collect --range <起點>..<終點>`);
    const headSha = tryGit(['rev-parse', headRef], cwd) || headRef;
    const short = (c) => c.slice(0, 10), same = mb === headSha;
    throw new Error([
      '這個分支沒有可比對的修改，沒有寫入任何檔案。',
      `- 基準 ${base}，merge-base ${short(mb)}，目前 HEAD ${short(headSha)}${same ? '（兩者相同：HEAD 的 commit 都已經在基準裡）' : '（兩者不同，但比對結果沒有差異）'}`,
      opts['no-worktree'] ? '- 沒有比對未提交的修改（--no-worktree）' : uncommitted ? '- 工作目錄的未提交修改沒有可收錄的內容' : '- 工作目錄沒有未提交的修改',
      ...mergedMrLines(branch, cwd),
    ].join('\n'));
  }
  // shortcut: uses the current checkout's ignore rules, also in --mr/--range mode; read rules from the target ref if that ever differs.
  const ignored = [];
  if (!opts['include-ignored'] && files.length) {
    let out = '';
    try { out = execFileSync('git', ['check-ignore', '--no-index', '-z', '--stdin'], { windowsHide: true, cwd, encoding: 'utf8', input: files.map((f) => f.path).join('\0') + '\0', stdio: ['pipe', 'pipe', 'ignore'] }); } catch { /* exit 1 = nothing ignored; other failures: keep all files */ }
    const hit = new Set(out.split('\0').filter(Boolean));
    if (hit.size) { ignored.push(...files.filter((f) => hit.has(f.path)).map((f) => f.path)); files = files.filter((f) => !hit.has(f.path)); }
  }
  if (!files.length) throw new Error([
    '沒有可比對的修改，沒有寫入任何檔案。',
    `- 比對到的 ${ignored.length} 個檔案都符合 .gitignore，已全部排除：`,
    ...ignored.slice(0, 10).map((p) => '  ' + p),
    ...(ignored.length > 10 ? [`  …還有 ${ignored.length - 10} 個`] : []),
    '要保留它們：加 --include-ignored',
  ].join('\n'));
  finalize(files);

  // Full new-file content so the report can expand context between hunks.
  const worktree = mode === 'branch' && !opts['no-worktree'];
  const headForShow = mode === 'branch' ? 'HEAD' : headRef;
  for (const f of files) {
    if (f.binary || f.generated || f.status === 'added' || f.status === 'deleted') continue;
    let c = null;
    try { c = worktree ? fs.readFileSync(path.join(root, f.path), 'utf8') : git(['show', `${headForShow}:${f.path}`], cwd); } catch { /* missing: no expand */ }
    if (c == null || c.includes('\0')) continue;
    const ls = c.split('\n');
    if (ls[ls.length - 1] === '') ls.pop();
    if (ls.length > MAX_CONTENT_LINES) f.contentTruncated = true;
    else f.content = ls.map((s) => s.replace(/\r$/, ''));
  }
  // EF migration schema from the added lines of each migration file.
  for (const f of files) {
    if (!isMigrationPath(f.path)) continue;
    const added = f.hunks.flatMap((h) => h.lines).filter((l) => l.t === '+').map((l) => l.s).join('\n');
    try { const s = parseMigration(added); if (s) f.schema = s; } catch { /* unparseable: ignore */ }
  }

  const logRange = mode === 'range' ? opts.range : `${mb}..${headRef}`;
  const commits = (tryGit(['log', '--format=%h%x09%s', logRange], cwd) || '')
    .split('\n').filter(Boolean).map((l) => { const [h, ...s] = l.split('\t'); return { hash: h, subject: s.join('\t') }; });
  const mbFull = tryGit(['rev-parse', mb], cwd) || mb;

  const diff = {
    base, baseline: mbFull.slice(0, 10), target, range: opts.range || null, branch,
    source: { mode, base, head: mode === 'branch' ? branch : headRef, mergeBase: mbFull.slice(0, 10), ...(mr ? { mr } : {}) },
    uncommitted, date: new Date().toISOString().slice(0, 10), commits, files, ignored,
  };
  return save(opts, cwd, key, diff, mr);
}

// Write diff.json (and a guide.json skeleton) into this source's work folder and point .code-mentor/current at it.
function save(opts, cwd, key, diff, mr) {
  const { files } = diff;
  fs.mkdirSync(path.join(cwd, DOCS), { recursive: true });
  fs.writeFileSync(path.join(cwd, WORK, '.gitignore'), '*\n');
  const slot = pickSlot(path.join(cwd, DOCS), slotBase(key), !!opts.new);
  const dir = path.join(cwd, DOCS, slot.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(cwd, CURRENT), slot.name + '\n');
  const dp = path.join(dir, 'diff.json'), gp = path.join(dir, 'guide.json');
  // re-collect with an existing guide: list what changed and move guide.json's file ids to the new numbering
  let delta = null;
  if (fs.existsSync(dp) && fs.existsSync(gp)) {
    try {
      const prev = JSON.parse(fs.readFileSync(dp, 'utf8')), guide = JSON.parse(fs.readFileSync(gp, 'utf8'));
      delta = diffDelta(prev, diff);
      delta.n = remapGuide(guide, delta.map);
      if (delta.n) fs.writeFileSync(gp, JSON.stringify(guide, null, 2) + '\n');
      delta.n += remapStations(dir, delta.map); // station files carry file and hunk references too
    } catch { delta = null; /* unreadable old files: no delta, guide left as is */ }
  }
  fs.writeFileSync(dp, JSON.stringify(diff, null, 1));

  let created = false;
  if (!fs.existsSync(gp)) {
    const guide = {
      title: mr?.title || '', summary: '', need: mr?.description || '', outOfScope: [], unknowns: [], evidence: '',
      scenarios: [{ id: 'main', title: '', actor: '', stations: [] }],
      mechanisms: [],
      files: {}, // filled only for the files that need an entry; a full list of empty entries was ~60k characters to read for nothing
    };
    fs.writeFileSync(gp, JSON.stringify(guide, null, 2) + '\n');
    created = true;
  }
  const legacy = fs.existsSync(path.join(cwd, WORK, 'guide.json'));
  return { diff, dir, created, reused: slot.reused, legacy, delta };
}
export function table(diff) {
  const mod = diff.source?.mode === 'module';
  const rows = [['id', 'status', mod ? 'loc' : '+/-', 'flags', 'path', 'hunks']];
  for (const f of diff.files) {
    rows.push([f.id, f.status, mod ? String(f.loc) : `+${f.additions}/-${f.deletions}`,
      [f.generated && 'gen', f.large && 'large', f.binary && 'bin'].filter(Boolean).join(',') || '-', f.path, String(f.hunks.length)]);
  }
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()).join('\n');
}

export function loadWork(cwd = process.cwd(), dir) {
  const d = workDir(cwd, dir);
  const rd = (n) => {
    const p = path.join(d, n);
    if (!fs.existsSync(p)) throw new Error(`找不到 ${p}，請先執行 code-mentor collect`);
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { throw new Error(`${p} JSON 格式錯誤：${e.message}`); }
  };
  const guide = rd('guide.json');
  return { diff: rd('diff.json'), guide, dir: d, stationIssues: mergeStations(guide, d) };
}

// Resolve a file id / hunk id / path to { file, hunk? }.
export function resolveRef(diff, ref) {
  const hm = /^(f\d+)#(\d+)$/.exec(ref);
  if (hm) {
    const f = diff.files.find((x) => x.id === hm[1]);
    const h = f?.hunks.find((x) => x.id === ref);
    return h ? { file: f, hunk: h } : null;
  }
  const f = diff.files.find((x) => x.id === ref || x.path === ref);
  return f ? { file: f } : null;
}

export function show(diff, ref) {
  const r = resolveRef(diff, ref);
  if (!r) throw new Error(`找不到 ${ref}`);
  const out = [];
  const hunks = r.hunk ? [r.hunk] : r.file.hunks;
  out.push(`# ${r.file.id} ${r.file.status} ${r.file.path}${r.file.oldPath && r.file.oldPath !== r.file.path ? ` (from ${r.file.oldPath})` : ''}`);
  for (const h of hunks) {
    out.push(`## ${h.id}  ${h.header}`);
    for (const l of h.lines) {
      const no = l.n != null ? String(l.n).padStart(5) : '     ';
      out.push(`${no} ${l.t}${l.s}`);
    }
  }
  return out.join('\n');
}
