import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { collect, loadWork, workDir } from './collect.mjs';
import { runCheck } from './run.mjs';
import { runBuild } from './run.mjs';
import { diffDelta, remapGuide } from './delta.mjs';
import { check, wordingProblem } from './check.mjs';
import { buildMd } from './build-md.mjs';
import { buildHtml, tabsHtml } from './build-html.mjs';
import { depthOf, promptHelp, DEPTH_INFO } from './prompt-help.mjs';
import { renderSvg, renderEr } from './svg.mjs';
import { parseSnapshot, resolveTables, markChanges, erInput, junctionOf } from './efsnapshot.mjs';
import { withCards } from './efmigration.mjs';
import { orderedGuide } from './order.mjs';

// node lib/selftest.mjs
const diff = {
  base: 'a', baseline: 'b', target: 'c', branch: 'x', date: '2026-01-01', commits: [],
  files: [{
    id: 'f1', path: 'a.js', status: 'M', additions: 3, deletions: 0,
    hunks: [{ id: 'f1#1', header: '@@ -0,0 +1,3 @@', lines: [1, 2, 3].map((n) => ({ t: '+', s: 'x' + n, n, o: null })) }],
  }],
};
const base = () => ({
  title: 't',
  scenarios: [{ id: 'sc1', title: 'S', stations: [{ id: 's1', title: 'Station', purpose: 'p', status: 'done', hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, side: 'new', text: 'n' }] }] }],
});
const step = (o = {}) => ({ title: 'T', text: 'x', hunk: 'f1#1', line: 1, to: 2, side: 'new', kind: 'why', ...o });
const withLogic = (o = {}, steps = [step()]) => ({ ...base(), logic: [{ id: 'l1', station: 's1', question: 'Q?', steps, ...o }] });
const counts = (g) => { const r = check(diff, g); return [r.errors.length, r.warnings.length]; };

assert.deepEqual(counts(base()), [0, 0], 'no logic: unchanged');
assert.deepEqual(counts(withLogic()), [0, 0], 'valid logic');
assert.equal(check(diff, withLogic({ station: 'nope' })).errors.length, 1, 'station missing');
assert.equal(check(diff, withLogic({}, [step({ hunk: 'f9#1' })])).errors.length, 1, 'hunk missing');
assert.equal(check(diff, withLogic({}, [step({ line: 9, to: undefined })])).errors.length, 1, 'line outside');
assert.equal(check(diff, withLogic({}, [step({ line: 2, to: 1 })])).errors.length, 1, 'to < line');
assert.equal(check(diff, withLogic({}, [])).errors.length, 1, 'empty steps');

const bare = () => { const g = base(); delete g.scenarios[0].stations[0].notes; return g; };
// an unwritten station blocks a normal build; --draft (the step-3.5 preview) turns it into a warning and counts it
{
  const r = check(diff, bare()), d = check(diff, bare(), undefined, undefined, { draft: true });
  assert.ok(r.errors.length === 1 && r.errors[0].includes('還沒寫') && r.unwritten.length === 1, 'unwritten station: error');
  assert.ok(d.errors.length === 0 && d.warnings.length === 1 && d.unwritten.length === 1, 'unwritten station + draft: warning');
}
assert.deepEqual([check(diff, { ...bare(), depth: '概覽' }).errors.length, check(diff, { ...bare(), depth: '概覽' }).warnings.length], [0, 0], '概覽 skips the unwritten check');
assert.equal(check(diff, { ...base(), depth: 'x' }).errors.length, 1, 'bad depth');
assert.ok(check(diff, { ...base(), depth: '教學' }).warnings.some((w) => w.includes('logic')), '教學 without logic warns');
assert.ok(!check(diff, { ...withLogic(), depth: '教學' }).warnings.some((w) => w.includes('logic')), '教學 with logic ok');
assert.equal(depthOf('教學 基準用 develop'), '教學');
assert.equal(depthOf('overview MR 123'), '概覽');
assert.equal(depthOf('加深成教學'), null);
assert.equal(depthOf(''), null);
assert.ok(promptHelp().includes('code-mentor 怎麼下 prompt'), 'prompt help block');

// layer views: tier, chain, kind names (資料庫 is the old name of 資料模型)
const diff2 = { ...diff, files: [...diff.files, { id: 'f2', path: 'b.cs', status: 'M', additions: 2, deletions: 0,
  hunks: [{ id: 'f2#1', header: '@@ -0,0 +1,2 @@', lines: [1, 2].map((n) => ({ t: '+', s: 'y' + n, n, o: null })) }] }] };
const st0 = (o = {}) => ({ title: 't', depth: '導讀', noTables: 'n/a', rules: [{ id: 'R1', rule: 'r', why: 'w' }], files: { 'a.js': { purpose: 'p' }, 'b.cs': { purpose: 'p' } }, features: [{ title: 'F', what: 'w', why: 'y', status: 'done', stations: ['s1'] }], scenarios: [{ id: 'sc1', title: 'S', stations: [{ id: 's1', title: 'Station', purpose: 'p', status: 'done',
  hunks: ['f1#1', 'f2#1'], chain: 'a → b', notes: [{ hunk: 'f1#1', line: 1, text: 'n' }, { hunk: 'f2#1', line: 1, text: 'd', tier: 'detail' }], ...o }] }] });
const warnsOf = (g) => check(diff2, g).warnings;
assert.deepEqual([check(diff2, st0()).errors.length, warnsOf(st0()).length], [0, 0], 'core + detail + chain: clean');
assert.equal(check(diff2, st0({ notes: [{ hunk: 'f1#1', line: 1, text: 'n', tier: 'deep' }] })).errors.length, 1, 'bad tier');
assert.equal(check(diff2, st0({ chain: 3 })).errors.length, 1, 'chain must be a string');
assert.ok(warnsOf(st0({ chain: undefined })).some((w) => w.includes('chain')), '導讀 across 2 files without chain warns');
assert.ok(!warnsOf({ ...st0({ chain: undefined }), depth: '概覽' }).some((w) => w.includes('chain')), '概覽 needs no chain');
assert.ok(warnsOf(st0({ notes: [{ hunk: 'f1#1', line: 1, text: 'd', tier: 'detail' }] })).some((w) => w.includes('只有 detail')), 'detail only warns');
assert.ok(warnsOf({ ...st0(), depth: '概覽' }).some((w) => w.includes('detail')), '概覽 with detail warns');
assert.equal(check(diff2, { ...st0(), kinds: { 資料庫: ['**/*.cs'] }, files: { 'a.js': { kind: '資料庫' } } }).errors.length, 0, 'old kind name 資料庫 accepted');
assert.equal(check(diff2, { ...st0(), kinds: { 資料模型: ['**/*.cs'] } }).errors.length, 0, 'kind 資料模型');
assert.equal(check(diff2, { ...st0(), files: { 'a.js': { kind: 'db' } } }).errors.length, 1, 'unknown kind');
const md2 = buildMd(diff2, st0());
assert.ok(md2.includes('（細部）') && md2.includes('**呼叫鏈**') && md2.includes('a → b'), 'guide.md marks detail notes and prints the chain');
{
  const mdc = buildMd(diff2, st0({ chain: 'worker\n  → Prepare(金鑰) // 加密\n  → 存進 DB   未實作' }));
  assert.ok(mdc.includes('  → Prepare(金鑰)  // 加密') && mdc.includes('  → 存進 DB        // 未實作'), 'chain notes align by display width in guide.md');
}
const html2 = buildHtml(diff2, st0());
assert.ok(html2.includes('function visibleNotes(') && html2.includes('function layerSelect('), 'html ships the layer views');

// 功能總覽: features
const ft = (fs0) => ({ ...st0(), features: fs0 });
assert.ok(warnsOf(ft(undefined)).some((w) => w.includes('features')), '導讀 without features warns');
assert.ok(!warnsOf({ ...ft(undefined), depth: '概覽' }).some((w) => w.includes('features')), '概覽 needs no features');
assert.equal(check(diff2, ft([{ title: 'F', what: 'w', why: 'y', stations: ['nope'] }])).errors.length, 1, 'feature points at a missing station');
assert.equal(check(diff2, ft([{ title: 'F', what: 'w', why: 'y', status: 'ok', stations: ['s1'] }])).errors.length, 1, 'bad feature status');
assert.ok(warnsOf(ft([{ title: 'F', what: 'w', why: 'y', stations: [] }])).some((w) => w.includes('沒有被任何功能')), 'station not in any feature warns');
assert.ok(buildMd(diff2, st0()).includes('## 功能總覽'), 'guide.md has the overview');
assert.ok(buildHtml(diff2, st0()).includes('function viewOverview('), 'html ships the overview tab');

// module mode: every hunk a station cites needs a note inside it (導讀／教學), and the wording talks about what the code does
const ctx = (s, n) => ({ t: ' ', s, n, o: n });
const dmod = { ...diff, base: null, target: '模組', source: { mode: 'module', paths: ['m.js'], at: null }, files: [{ id: 'f1', path: 'm.js', status: 'module', additions: 0, deletions: 0, loc: 6,
  hunks: [{ id: 'f1#1', header: '@@ -1,3 +1,3 @@', lines: [1, 2, 3].map((n) => ctx('a' + n, n)) }, { id: 'f1#2', header: '@@ -4,3 +4,3 @@', lines: [4, 5, 6].map((n) => ctx('b' + n, n)) }] }] };
const gm = (o = {}) => ({ title: 't', depth: '導讀', noTables: 'n/a', rules: [{ id: 'R1', rule: 'r', why: 'w' }], features: [{ title: 'F', what: 'w', why: 'y', stations: ['s1'] }], files: { 'm.js': { purpose: 'p' } },
  scenarios: [{ id: 'sc1', title: 'S', stations: [{ id: 's1', title: 'Station', purpose: 'p', status: 'done', hunks: ['f1'], notes: [{ hunk: 'f1#1', line: 2, text: 'n' }], ...o }] }] });
const mw = (g) => check(dmod, g);
assert.deepEqual(mw(gm({ notes: [{ hunk: 'f1#1', line: 2, text: 'n' }, { hunk: 'f1', line: 4, to: 5, text: 'n' }] })), { errors: [], warnings: [], unwritten: [] }, 'module: every cited hunk annotated is clean');
assert.ok(mw(gm()).warnings.some((w) => w.includes('引用了 f1#2 但沒有註解')), 'module: unannotated hunk warns');
assert.ok(!mw({ ...gm(), depth: '概覽' }).warnings.some((w) => w.includes('沒有註解')), 'module: 概覽 does not warn');
assert.ok(mw(gm({ notes: [] })).errors.some((w) => w.includes('還沒寫（有程式但') ), 'module: no-notes wording (no 變更)');
assert.ok(mw({ ...gm(), files: {} }).warnings.some((w) => w.includes('files.purpose')), 'module: status module still needs purpose');
assert.ok(!check(diff2, st0({ hunks: ['f1#1', 'f2#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }] })).warnings.some((w) => w.includes('沒有註解')), 'diff mode: no per-hunk note warning');

// depth badge: the badge is rendered in the browser by head(), so check what it reads (embedded depth + definitions)
for (const dp of ['概覽', '導讀', '教學']) {
  const hh = buildHtml(diff2, { ...st0(), depth: dp });
  assert.ok(hh.includes('class="depth-badge"') && hh.includes(`"depth":"${dp}"`) && hh.includes(`"${dp}":"${DEPTH_INFO[dp]}"`), `html depth badge ${dp}`);
  assert.ok(buildMd(diff2, { ...st0(), depth: dp }).includes(`> 範圍與深度：Diff:${dp}（`) && buildMd(diff2, { ...st0(), depth: dp }).includes(`${DEPTH_INFO[dp]}）`), `guide.md depth ${dp}`);
}
assert.ok(buildHtml(diff2, { ...st0(), depth: undefined }).includes("G.depth || '導讀'"), 'html badge defaults to 導讀');
// build --draft: the page and guide.md say the report is a draft and how many stations are unwritten
assert.ok(buildHtml(diff2, st0(), { draft: 2 }).includes('"draft":2') && buildHtml(diff2, st0()).includes('"draft":0'), 'html draft count embedded');
assert.ok(buildMd(diff2, st0(), { draft: 2 }).includes('草稿：2 站還沒寫') && !buildMd(diff2, st0()).includes('草稿'), 'md draft line only in drafts');
assert.ok(buildMd(diff2, { ...st0(), depth: undefined }).includes('> 範圍與深度：Diff:導讀'), 'guide.md depth defaults to 導讀');

// 主線 (spines) and chain ⇒ 寫入
{
  const dS = { ...diff, files: [{ ...diff.files[0], hunks: [{ ...diff.files[0].hunks[0], lines: [{ t: '+', s: 'await db.SaveChangesAsync();', n: 1, o: null }, ...diff.files[0].hunks[0].lines.slice(1)] }] }] };
  const sp = (o = {}) => ({ id: 'p1', title: 'P', diagram: { nodes: [{ id: 'a', label: 'A' }], edges: [] },
    steps: [{ file: 'f1', does: 'save', writes: 'T', station: 's1', ref: 'f1#1:1', rule: 'R1' }],
    example: [{ table: 'T', op: '新增', row: 'Id=1', ref: 'f1#1:1' }], failure: [{ when: 'x', leaves: 'y', unverified: true }], recall: 'Q?', ...o });
  const g = (o = {}) => ({ ...withLogic(), depth: '教學', rules: [{ id: 'R1', rule: 'r', why: 'w' }], ...o });
  const E = (x) => check(dS, x).errors, W = (x) => check(dS, x).warnings;
  assert.ok(E(g()).some((e) => e.includes('spines')), '教學 + SaveChanges without spines is an error');
  assert.ok(!E(g({ noSpine: 'seed only' })).some((e) => e.includes('spines')), 'noSpine exempts');
  assert.ok(!E({ ...g(), depth: '導讀' }).some((e) => e.includes('spines')), '導讀 without spines is not an error');
  assert.deepEqual([E(g({ spines: [sp()] })).length, W(g({ spines: [sp()] })).filter((w) => w.includes('主線')).length], [0, 0], 'valid spine');
  assert.ok(E(g({ spines: [sp({ steps: [{ does: 'x', station: 'nope', ref: 'f1#1:1' }] })] })).some((e) => e.includes('station')), 'spine step to a missing station');
  assert.ok(W(g({ spines: [sp({ steps: [{ does: 'x', writes: 'T', ref: 'f1#1:1' }] })] })).some((w) => w.includes('沒有連到任何站')), 'step without station warns');
  assert.ok(W(g({ spines: [sp({ steps: [{ does: 'x', writes: 'T', station: 's1' }] })] })).some((w) => w.includes('沒有出處')), 'claim without ref warns');
  assert.ok(E(g({ spines: [sp({ example: [{ table: 'T', ref: 'f1#1:9' }] })] })).some((e) => e.includes('ref')), 'bad ref is an error');
  assert.ok(E(g({ spines: [sp()], features: [{ title: 'F', spine: 'p9', stations: ['s1'] }] })).some((e) => e.includes('p9')), 'feature points at a missing spine');
  const withChain = (c) => g({ noSpine: 'x', scenarios: [{ id: 'sc1', title: 'S', stations: [{ ...base().scenarios[0].stations[0], chain: c }] }] });
  assert.ok(W(withChain('a → b')).some((w) => w.includes('⇒')), 'SaveChanges with no ⇒ in chain warns');
  assert.ok(!W(withChain('a → b ⇒ 寫入 T')).some((w) => w.includes('⇒')), 'chain with ⇒ ok');
  assert.ok(buildMd(dS, g({ spines: [sp()] })).includes('## 主線'), 'guide.md has the spine');
  assert.ok(buildHtml(dS, g({ spines: [sp()] })).includes('function viewSpine('), 'html ships the spine tab');
  const rg = { spines: [sp()] }; remapGuide(rg, { f1: { id: 'f3' } });
  assert.deepEqual([rg.spines[0].steps[0].file, rg.spines[0].steps[0].ref], ['f3', 'f3#1:1'], 'remap moves spine file/ref');
}

// diagrams: wrapping, fan-out labels, diagramFile, [text](diagrams/…) links
{
  const D = { type: 'flow', nodes: [
    { id: 'h', label: 'Tenant CreateAuthorizedNaturalPersonCommandHandler（f109）', kind: 'focal' },
    { id: 'a', label: 'Base SaveAuthorizationLetterCommandHandler（f38）⇒ FileMeta', kind: 'external' },
    { id: 'b', label: 'Customer EnsureAuthorizedNaturalPersonAccountCommandHandler（f61）⇒ SCUser／NaturalPerson', kind: 'external' },
    { id: 'c', label: 'Tenant CompanySCUser 新增一列', kind: 'focal' }, { id: 'd', label: 'Base 補償刪檔', kind: 'pending' }],
  edges: [{ from: 'h', to: 'a', label: '① 存 PDF，回 fileUid' }, { from: 'h', to: 'b', label: '② 備妥帳號，回 userTenantId' }, { from: 'h', to: 'c', label: '③ SaveChanges' }, { from: 'h', to: 'd', label: '②③ 失敗時', dashed: true }] };
  const svg = renderSvg(D);
  const rects = [...svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" rx="(\d+)"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], node: m[5] === '9' }));
  assert.ok(rects.filter((r) => r.node).every((r) => r.w <= 260), 'node width <= 260');
  const lb = rects.filter((r) => !r.node);
  assert.equal(lb.length, 4, '4 edge labels');
  const hit = (p, q) => p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y;
  assert.ok(lb.every((p, i) => lb.every((q, j) => i === j || !hit(p, q))), 'edge labels do not overlap each other');
  assert.ok(lb.every((p) => rects.filter((r) => r.node).every((q) => !hit(p, q))), 'edge labels do not cover nodes');
  assert.ok(svg.includes('<title>Customer EnsureAuthorizedNaturalPersonAccountCommandHandler（f61）⇒ SCUser／NaturalPerson</title>') && svg.includes('…'), 'cut label keeps full text in <title>');
  const sp1 = { id: 'p1', title: 'P', diagram: D, steps: [{ does: 'x', writes: 'T', station: 's1', ref: 'f1#1:1' }], failure: [{ leaves: 'y', unverified: true }], recall: 'Q' };
  const W2 = check(diff, { ...base(), spines: [sp1] }).warnings;
  assert.ok(W2.some((w) => w.includes('節點 h')) && W2.some((w) => w.includes('邊 h→a')) && W2.some((w) => w.includes('連出 4 條')), 'long diagram warnings name the node');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-diag-'));
  fs.mkdirSync(path.join(tmp, 'diagrams')); fs.writeFileSync(path.join(tmp, 'diagrams', 'p1.html'), 'x');
  const gF = (o) => ({ ...base(), spines: [{ ...sp1, diagram: undefined, ...o }] });
  assert.ok(!check(diff, gF({ diagramFile: 'diagrams/p1.html' }), tmp).warnings.some((w) => w.includes('缺少 diagram')), 'diagramFile replaces diagram');
  assert.equal(check(diff, gF({ diagramFile: 'diagrams/p1.html' }), tmp).errors.length, 0, 'existing diagramFile ok');
  assert.ok(check(diff, gF({ diagramFile: 'diagrams/no.html' }), tmp).errors.some((e) => e.includes('不存在')), 'missing diagramFile is an error');
  assert.ok(check(diff, gF({ diagramFile: '../a.html' }), tmp).errors.some((e) => e.includes('diagrams/')), 'diagramFile outside diagrams/ is an error');
  const gL = (t) => { const g = base(); g.scenarios[0].stations[0].callouts = [{ kind: 'why', text: t }]; return g; };
  assert.equal(check(diff, gL('[看](diagrams/p1.html)'), tmp).errors.length, 0, 'link to an existing diagram');
  assert.ok(check(diff, gL('[看](diagrams/no.html)'), tmp).errors.some((e) => e.includes('不存在')), 'link to a missing diagram');
  fs.rmSync(tmp, { recursive: true, force: true });
  // the browser inl(): load js-highlight.js's helpers in a sandbox
  const hl = fs.readFileSync(new URL('../templates/js-highlight.js', import.meta.url), 'utf8');
  const src = hl.slice(hl.indexOf('var ESC'), hl.indexOf('function md('));
  const inl = new Function(src + '\nreturn inl;')();
  assert.equal(inl('[看完整圖](diagrams/p1-confirm.html)'), '<a href="diagrams/p1-confirm.html" target="_blank" rel="noopener">看完整圖</a>', 'diagram link');
  assert.equal(inl('[x](javascript:alert(1))'), '[x](javascript:alert(1))', 'javascript: stays text');
  assert.equal(inl('[x](../a.html)'), '[x](../a.html)', '../ stays text');
  assert.equal(inl('[x](diagrams/../a.html)'), '[x](diagrams/../a.html)', 'diagrams/.. stays text');
  assert.equal(inl('[x](https://e.com)'), '[x](https://e.com)', 'http stays text');
}

// 資料表: snapshot parsing, check, the tab shown only when it has content
{
  const SNAP = `modelBuilder.Entity("App.Models.Tenant", b =>
    {
        b.Property<long>("TenantId").ValueGeneratedOnAdd().HasColumnType("bigint").HasColumnName("TenantID");
        SqlServerPropertyBuilderExtensions.UseIdentityColumn(b.Property<long>("TenantId"));
        b.HasKey("TenantId");
        b.ToTable("Tenant", (string)null);
    });
modelBuilder.Entity("App.Models.CompanyScuser", b =>
    {
        b.Property<long>("Id").HasColumnType("bigint");
        b.Property<string>("Name").IsRequired().HasMaxLength(50).HasColumnType("nvarchar(50)").HasComment("名稱");
        b.Property<string>("Note").HasColumnType("nvarchar(max)");
        b.Property<int?>("Status").HasColumnType("int");
        b.Property<long>("TenantId").HasColumnType("bigint").HasColumnName("TenantID");
        b.HasKey("Id");
        b.ToTable("CompanySCUser", null, t => { t.HasComment("x"); });
    });
modelBuilder.Entity("App.Models.CompanyScuser", b =>
    {
        b.HasOne("App.Models.Tenant", "Tenant").WithMany().HasForeignKey("TenantId").IsRequired();
    });`;
  const m = parseSnapshot(SNAP), e = m.get('CompanyScuser');
  assert.equal(m.get('App.Models.CompanyScuser'), e, 'short and full entity names');
  assert.equal(e.table, 'CompanySCUser', 'ToTable with extra arguments');
  assert.deepEqual(e.columns.map((c) => [c.name, c.nullable, c.maxLength, c.key]), [['Id', false, null, 'PK'], ['Name', false, 50, ''], ['Note', true, null, ''], ['Status', true, null, ''], ['TenantID', false, null, 'FK → Tenant（多對一）']], 'columns: IsRequired, ?, HasColumnName, HasKey, FK');
  assert.deepEqual(e.fks, [{ column: 'TenantID', toTable: 'Tenant', card: 'N:1' }], 'HasOne/HasForeignKey, WithMany = many-to-one');
  assert.equal(m.get('Tenant').columns.length, 1, 'UseIdentityColumn does not repeat a property');
  assert.equal(e.columns[1].comment, '名稱', 'HasComment');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-tables-'));
  try {
    fs.mkdirSync(path.join(tmp, 'Migrations')); fs.writeFileSync(path.join(tmp, 'Migrations', 'AppContextModelSnapshot.cs'), SNAP);
    const tb = (o = {}, cols = [{ name: 'Name', meaning: '名稱', source: '畫面欄位「名稱」→ API 欄位 name' }]) => ({ ...st0(), noTables: undefined,
      tables: [{ id: 't1', name: 'CompanySCUser', entity: 'CompanyScuser', db: 'App', access: '寫入', purpose: 'p', stations: ['s1'], from: { snapshot: 'Migrations/AppContextModelSnapshot.cs', entity: 'CompanyScuser' }, columns: cols, status: 'verified', ...o }] });
    const C = (g) => check(diff2, g, undefined, tmp);
    assert.deepEqual([C(tb()).errors, C(tb()).warnings], [[], []], 'valid table');
    assert.ok(C(tb({}, [{ name: 'Nope', meaning: 'x', source: 'y' }])).errors.some((x) => x.includes('Nope')), 'column missing from the snapshot is an error');
    assert.ok(C(tb({}, [{ name: 'name', source: 'y' }])).warnings.some((x) => x.includes('meaning')), 'used column without meaning warns');
    assert.ok(!C(tb({ access: '讀取' }, [{ name: 'Name', meaning: 'm' }])).warnings.length, '讀取 needs no source');
    assert.ok(C(tb({ access: 'rw' })).errors.some((x) => x.includes('access')), 'bad access');
    assert.ok(C(tb({ stations: ['nope'] })).errors.some((x) => x.includes('nope')), 'unknown station');
    assert.ok(C(tb({ from: { snapshot: 'no.cs' } })).errors.some((x) => x.includes('no.cs')), 'missing snapshot');
    assert.ok(C(tb({ from: undefined, evidence: [] })).errors.some((x) => x.includes('evidence')), 'no from needs evidence');
    assert.ok(C(tb({ from: undefined, evidence: ['Migrations/AppContextModelSnapshot.cs'] })).errors.some((x) => x.includes('type')), 'no from needs column types');
    assert.ok(warnsOf({ ...st0(), noTables: undefined }).some((x) => x.includes('沒有 tables')), '導讀 without tables warns');
    assert.ok(!warnsOf(st0()).some((x) => x.includes('tables')), 'noTables silences it');
    assert.ok(!warnsOf({ ...st0(), noTables: undefined, depth: '概覽' }).some((x) => x.includes('沒有 tables')), '概覽 needs no tables');
    const r = resolveTables(tb(), tmp).tables[0];
    assert.deepEqual([r.table, r.total, r.columns.filter((c) => c.used).map((c) => c.name)], ['CompanySCUser', 5, ['Name']], 'merged with the snapshot');
    const ht = buildHtml(diff2, tb(), { root: tmp });
    assert.ok(ht.includes('data-t="tables"') && ht.includes('"dbGroups":[{"database":"","ids":["t1"],"svg":"\\u003csvg'), 'tables tab and ER diagram');
    assert.ok(buildMd(diff2, tb(), { root: tmp }).includes('## 資料表') && buildMd(diff2, tb(), { root: tmp }).includes('完整 5 個欄位見 HTML'), 'guide.md lists the tables');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const h0 = buildHtml(diff2, st0());
  assert.ok(!h0.includes('data-t="tables"') && !h0.includes('data-t="mech"') && h0.includes('data-t="scenario"') && h0.includes('data-t="files"'), 'empty tabs are not shown');
  const hm = buildHtml(diff2, { ...st0(), mechanisms: [{ id: 'm1', title: 'M' }] });
  assert.ok(hm.includes('data-t="logic"') && !hm.includes('data-t="mech"'), 'mechanisms only: 邏輯與機制 tab, no mech tab');
  const order = (g) => [...tabsHtml(g).matchAll(/data-t="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(order({ features: [{}], spines: [{}], dbTables: [{}], logic: [{}], mechanisms: [{}], erSvg: '<svg/>' }), ['overview', 'spine', 'tables', 'logic', 'scenario', 'files'], 'tab order: rules → data flow → logic → code');
  assert.deepEqual(order({ erSvg: '<svg/>' }), ['tables', 'scenario', 'files'], 'erSvg alone shows the 資料表 tab');
  assert.ok(tabsHtml({ logic: [{}] }).includes('>邏輯與機制<'), 'logic tab name');
}

// 業務規則: rules, step.rule, column.rule, data -> Table.Column
{
  const tbl = (cols = [{ name: 'Status', type: 'int', meaning: 'm', source: 's', rule: 'R1' }]) => [{ id: 't1', name: 'CompanySCUser', access: '寫入', evidence: ['e.cs'], stations: ['s1'], columns: cols }];
  const R1 = { id: 'R1', rule: '一張自然人憑證對一個登入帳號', why: 'w', not: 'HMAC 不是憑證登入的驗證步驟', data: 'companyscuser.status', example: '王小明' };
  const spR = (rule) => ({ id: 'p1', title: 'P', diagram: { nodes: [{ id: 'a', label: 'A' }], edges: [] }, steps: [{ file: 'f1', does: 'save', writes: 'CompanySCUser', station: 's1', ref: 'f1#1:1', rule }], failure: [{ when: 'x', leaves: 'y', unverified: true }], recall: 'Q?' });
  const rl = (o = {}) => ({ ...st0(), noTables: undefined, tables: tbl(), rules: [R1], features: [{ ...st0().features[0], spine: 'p1' }], ...o });
  const E = (g) => check(diff2, g).errors, W = (g) => check(diff2, g).warnings;
  assert.deepEqual([E(rl({ spines: [spR('R1')] })), W(rl({ spines: [spR('R1')] }))], [[], []], 'valid rules, step.rule, column.rule, data');
  assert.ok(E(rl({ rules: [R1, { ...R1 }] })).some((e) => e.includes('id 重複')), 'duplicate rule id');
  assert.ok(E(rl({ rules: [{ rule: 'x' }] })).some((e) => e.includes('缺少 id')), 'rule without id');
  assert.ok(E(rl({ rules: [{ ...R1, rule: '' }] })).some((e) => e.includes('缺少 rule')), 'rule without text');
  assert.ok(E(rl({ spines: [spR('R9')] })).some((e) => e.includes('"R9"')), 'step points at a missing rule');
  assert.ok(E(rl({ tables: tbl([{ name: 'Status', type: 'int', meaning: 'm', source: 's', rule: 'R9' }]) })).some((e) => e.includes('"R9"')), 'column points at a missing rule');
  assert.ok(E(rl({ rules: [{ ...R1, data: 'Nope.Status' }] })).some((e) => e.includes('Nope')), 'data table missing');
  assert.ok(E(rl({ rules: [{ ...R1, data: ['CompanySCUser.Status', 'CompanySCUser.Nope'] }] })).some((e) => e.includes('Nope')), 'data column missing');
  assert.ok(E(rl({ tables: undefined, noTables: 'x' })).some((e) => e.includes('tables')), 'data without tables');
  assert.ok(!W({ ...st0(), rules: undefined }).some((w) => w.includes('沒有 rules')), 'dev-only features need no rules');
  assert.ok(!W({ ...st0(), rules: undefined, depth: '概覽' }).some((w) => w.includes('rules')), '概覽 needs no rules');
  assert.ok(W(rl({ spines: [spR(undefined)] })).some((w) => w.includes('沒填 rule')), 'writes without rule warns');
  assert.ok(!W(rl({ depth: '概覽', spines: [spR(undefined)] })).some((w) => w.includes('rule')), '概覽: no rule warnings');
  assert.ok(W(rl({ rules: [{ ...R1, why: '' }] })).some((w) => w.includes('缺少 why')), 'rule without why warns');
  assert.deepEqual(resolveTables({ tables: [{ id: 't', name: 'T', columns: [{ name: 'A', rule: 'R1' }] }] }).tables[0].columns[0].rule, 'R1', 'resolveTables keeps column.rule');
  // HTML: the overview tab shows with rules only; the page helpers render the anchors and the links back
  const only = { title: 't', scenarios: base().scenarios, rules: [R1], tables: tbl(), spines: [spR('R1')] };
  const hr = buildHtml(diff, only);
  assert.ok(hr.includes('data-t="overview"') && hr.includes('一張自然人憑證對一個登入帳號'), 'overview tab with rules only');
  assert.ok(!buildHtml(diff, base()).includes('data-t="overview"'), 'no rules, no features: no overview tab');
  const hl = fs.readFileSync(new URL('../templates/js-highlight.js', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../templates/js-tabs.js', import.meta.url), 'utf8');
  const page = new Function('G', 'document', hl.slice(hl.indexOf('var ESC'), hl.indexOf('function md(')) + app.slice(app.indexOf('var BIZ_RULES'), app.indexOf('function stationRef(')) + '\nreturn { ruleLinks: ruleLinks, featureRuleRows: featureRuleRows };');
  const P = page({ rules: [R1], dbTables: tbl(), features: [{ title: 'F', rules: ['R1'] }] }, { createElement: () => ({}) });
  assert.ok(P.featureRuleRows({ rules: ['R1'] }).includes('id="r-R1"') && P.featureRuleRows({ rules: ['R1'] }).includes('一張自然人憑證對一個登入帳號'), 'legacy feature card: rule as its requirement, with the r- anchor');
  assert.ok(P.featureRuleRows({ rules: ['R1'], requirement: 'x' }) === '<span id="r-R1"></span>', 'card with its own requirement: anchor only');
  assert.ok(P.ruleLinks('R1', '為了', 'forr').includes('data-go="r-R1"') && P.ruleLinks(['R1'], '為了', 'forr').includes('為了：'), 'step.rule links back to the rule');
  const P2 = page({ rules: [R1], dbTables: tbl() }, { createElement: () => ({}) });
  assert.ok(!P2.ruleLinks('R1', '為了', 'forr').includes('data-go'), 'a rule no card holds is plain text, not a dead link');
  assert.ok(hr.includes("ruleLinks(st.rule, '為了'") && hr.includes("ruleLinks(c.rule, '服務規則'"), 'spine steps and columns use the rule links');
  const mr = buildMd(diff2, rl({ spines: [spR('R1')] }));
  assert.ok(!mr.includes('## 業務規則'), 'guide.md: no separate rules list');
  assert.ok(mr.includes('為了：R1 一張自然人憑證') && mr.includes('（規則 R1）'), 'guide.md: step and column rules');
}

// 閱讀順序：只寫主線順序，功能、情境、站跟著排；id、編號、內容不變
{
  const S = (id, o = {}) => ({ id, title: 'S' + id, purpose: 'p', status: 'done', hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }], ...o });
  const P = (id, stations) => ({ id, title: 'P' + id, diagram: { nodes: [{ id: 'a', label: 'A' }], edges: [] }, steps: stations.map((s) => ({ does: 'x', writes: 'T', station: s, ref: 'f1#1:1', rule: 'R1' })), failure: [{ leaves: 'y', unverified: true }], recall: 'Q' });
  const ROs = [{ id: 'verify', label: '確認需求', default: true, why: '成功路徑先', spines: ['p2', 'p1', 'p3'] }, { id: 'maintain', label: '修改程式', spines: ['p1', 'p3', 'p2'] }];
  const g = { title: 't', depth: '導讀', noTables: 'n/a', rules: [{ id: 'R1', rule: 'r', why: 'w' }], files: { 'a.js': { purpose: 'p' } },
    scenarios: [{ id: 'A', title: '審核', stations: [S('s0'), S('s1'), S('s1a', { parent: 's1' }), S('s2')] }, { id: 'B', title: '管理', stations: [S('s3')] }],
    features: [{ title: 'F1', what: 'w', why: 'y', spine: 'p1', stations: ['s1'] }, { title: 'F2', what: 'w', why: 'y', spines: ['p2'], stations: ['s2'] }, { title: 'F3', what: 'w', why: 'y', spine: 'p3', stations: ['s3'] }, { title: 'F0', what: 'w', why: 'y', stations: ['s0'] }],
    spines: [P('p1', ['s1', 's1a']), P('p2', ['s2']), P('p3', ['s3'])], readingOrders: ROs };
  assert.deepEqual([check(diff, g).errors, check(diff, g).warnings], [[], []], 'reading orders: clean');
  const view = (o) => ({ sp: o.spines.map((x) => x.s.id + ':' + x.n), f: o.feats.map((x) => x.f.title + ':' + x.n), sc: o.scens.map((x) => x.sc.id + '[' + x.stations.map((s) => s.id).join(',') + ']') });
  const v = view(orderedGuide(g, 'verify')), m = view(orderedGuide(g, 'maintain'));
  assert.deepEqual(v, { sp: ['p2:2', 'p1:1', 'p3:3'], f: ['F2:2', 'F1:1', 'F3:3', 'F0:4'], sc: ['A[s0,s2,s1,s1a]', 'B[s3]'] }, 'verify: spines, features and stations follow, sub-station with its parent, s0 (no spine) stays first');
  assert.deepEqual(m, { sp: ['p1:1', 'p3:3', 'p2:2'], f: ['F1:1', 'F3:3', 'F2:2', 'F0:4'], sc: ['A[s0,s1,s1a,s2]', 'B[s3]'] }, 'maintain: a different order, same ids and numbers');
  assert.deepEqual(view(orderedGuide(g, 'nope')), v, 'unknown id: the default');
  // a step on a shared station (s1a, used by p2 too) does not pull s1 to the front
  const gs = { ...g, scenarios: [{ ...g.scenarios[0], stations: g.scenarios[0].stations.map((s) => (s.id === 's1a' ? { ...s, shared: true } : s)) }, g.scenarios[1]], spines: [P('p1', ['s1']), P('p2', ['s2', 's1a']), P('p3', ['s3'])] };
  assert.deepEqual(view(orderedGuide(gs, 'verify')).sc, ['A[s0,s2,s1,s1a]', 'B[s3]'], 'shared station steps do not rank their main station');
  assert.deepEqual(view(orderedGuide({ ...g, readingOrders: undefined }, 'verify')).sp, ['p1:1', 'p2:2', 'p3:3'], 'no readingOrders: written order');
  const ids = (o) => o.scens.flatMap((x) => x.stations).map((s) => s.id + '=' + s.title).sort().join();
  assert.equal(ids(orderedGuide(g, 'verify')), ids(orderedGuide(g, 'maintain')), 'same stations and content in both orders');
  const md = buildMd(diff, g);
  assert.ok(md.indexOf('### 2. F2') < md.indexOf('### 1. F1') && md.indexOf('### 2. Pp2') < md.indexOf('### 1. Pp1') && md.indexOf('Ss2') < md.indexOf('#### 2. Ss1'), 'guide.md: default order, original numbers');
  const E = (o) => check(diff, { ...g, readingOrders: o }).errors;
  assert.ok(E([{ ...ROs[0], spines: ['p2', 'p1'] }]).some((e) => e.includes('漏了 p3')), 'order must list every spine');
  assert.ok(E([{ ...ROs[0], spines: ['p2', 'p1', 'p3', 'p1'] }]).some((e) => e.includes('"p1" 重複')), 'no duplicates');
  assert.ok(E([{ ...ROs[0], spines: ['p2', 'p1', 'p3', 'p9'] }]).some((e) => e.includes('"p9"')), 'no unknown spines');
  assert.ok(E([ROs[0], { ...ROs[1], default: true }]).some((e) => e.includes('2 個 default')), 'one default at most');
  assert.ok(E([{ ...ROs[0], stations: ['s1'] }]).some((e) => e.includes('不要寫 stations')), 'stations are derived, not written');
  const hm = buildHtml(diff, g);
  assert.ok(hm.includes('function orderedGuide(') && hm.includes('function orderSwitch('), 'html ships the reading-order switch');
}

// 功能可以有多條主線；主線步驟要落在所屬功能的站，共用站例外
{
  const S = (id, o = {}) => ({ id, title: 'S' + id, purpose: 'p', status: 'done', hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }], ...o });
  const P = (id, stations) => ({ id, title: 'P' + id, diagram: { nodes: [{ id: 'a', label: 'A' }], edges: [] }, steps: stations.map((s) => ({ does: 'x', writes: 'T', station: s, ref: 'f1#1:1', rule: 'R1' })), failure: [{ leaves: 'y', unverified: true }], recall: 'Q' });
  const g = (o = {}) => ({ title: 't', depth: '導讀', noTables: 'n/a', rules: [{ id: 'R1', rule: 'r', why: 'w' }], files: { 'a.js': { purpose: 'p' } },
    scenarios: [{ id: 'sc', title: 'SC', stations: [S('s1'), S('s1a', { parent: 's1' }), S('s2'), S('s3')] }],
    features: [{ title: '管理', what: 'w', why: 'y', spines: ['p1', 'p2'], stations: ['s1'] }, { title: '審核', what: 'w', why: 'y', spine: 'p3', stations: ['s2', 's3'] }],
    spines: [P('p1', ['s1', 's1a']), P('p2', ['s1']), P('p3', ['s2'])],
    readingOrders: [{ id: 'verify', label: '確認需求', default: true, spines: ['p1', 'p2', 'p3'] }, { id: 'maintain', label: '修改程式', spines: ['p3', 'p2', 'p1'] }], ...o });
  const C = (x) => check(diff, x);
  assert.deepEqual([C(g()).errors, C(g()).warnings], [[], []], 'two spines on one feature, sub-station covered, old spine string: clean');
  const hm = buildHtml(diff, g()), md = buildMd(diff, g());
  assert.ok(hm.includes('(f.spines || (f.spine ? [f.spine] : [])).map(spineRef)'), 'html lists every spine of a feature');
  assert.ok(md.includes('- **主線**：Pp1') && md.includes('- **主線**：Pp2') && md.includes('- **主線**：Pp3'), 'guide.md lists both spines');
  const off = g({ spines: [P('p1', ['s1', 's2']), P('p2', ['s1']), P('p3', ['s2'])] });
  assert.ok(C(off).warnings.some((w) => w.includes('主線 p1 第 2 步標在 s2') && w.includes('管理')), 'step on another feature\'s station warns');
  const sh = { ...off, scenarios: [{ ...off.scenarios[0], stations: off.scenarios[0].stations.map((s) => (s.id === 's2' ? { ...s, shared: true } : s)) }] };
  assert.ok(!C(sh).warnings.some((w) => w.includes('不屬於功能')), 'shared station: no warning');
  assert.ok(buildMd(diff, sh).includes('Ss2（共用）') && buildHtml(diff, sh).includes('SHARED_CHIP'), 'shared station is marked');
  assert.ok(C(g({ spines: [P('p1', ['s2', 's3', 's2']), P('p2', ['s1']), P('p3', ['s2'])] })).errors.some((e) => e.includes('主線 p1 有 3 步')), '3 off-feature steps: error');
  assert.ok(C(g({ features: [{ title: 'F', what: 'w', why: 'y', spine: 'p1', spines: ['p2'], stations: ['s1'] }] })).errors.some((e) => e.includes('只能填一個')), 'spine and spines both: error');
  assert.ok(C(g({ features: [{ title: 'F', what: 'w', why: 'y', spines: ['p1', 'p9'], stations: ['s1', 's2', 's3'] }] })).errors.some((e) => e.includes('"p9"')), 'unknown spine id');
  assert.ok(C(g({ features: [{ title: 'F', what: 'w', why: 'y', spines: ['p1'], stations: ['s1', 's2', 's3'] }] })).warnings.some((w) => w.includes('主線 p2 沒有掛在任何功能下')), 'spine under no feature warns');
}

// 關聯：snapshot 的 WithOne／WithMany、migration 的唯一索引、多對多關聯表、圖上的 1／N
{
  const S = `modelBuilder.Entity("A.User", b => { b.Property<long>("Id"); b.HasKey("Id"); b.ToTable("User"); });
modelBuilder.Entity("A.Role", b => { b.Property<long>("Id"); b.HasKey("Id"); b.ToTable("Role"); });
modelBuilder.Entity("A.Profile", b => { b.Property<long>("Id"); b.Property<long>("UserId"); b.HasKey("Id"); b.ToTable("Profile"); });
modelBuilder.Entity("A.UserRole", b => { b.Property<long>("UserId"); b.Property<long>("RoleId"); b.HasKey("UserId", "RoleId"); b.ToTable("UserRole"); });
modelBuilder.Entity("A.Profile", b => { b.HasOne("A.User", "User").WithOne("Profile").HasForeignKey("A.Profile", "UserId"); });
modelBuilder.Entity("A.UserRole", b => { b.HasOne("A.User", null).WithMany().HasForeignKey("UserId"); b.HasOne("A.Role", null).WithMany("Users").HasForeignKey("RoleId"); });`;
  const m = parseSnapshot(S);
  assert.deepEqual(m.get('Profile').fks, [{ column: 'UserId', toTable: 'User', card: '1:1' }], 'WithOne = one-to-one');
  assert.deepEqual(m.get('UserRole').junction, ['User', 'Role'], 'two-FK composite key = many-to-many link table');
  assert.equal(m.get('Profile').junction, null, 'one FK is not a link table');
  assert.equal(junctionOf(['A', 'B'], [{ column: 'A', toTable: 'X', card: 'N:1' }, { column: 'B', toTable: 'X', card: 'N:1' }]), null, 'two FKs to the same table are not many-to-many');
  const mt = withCards([{ name: 'P', change: 'added', columns: [], pks: ['Id'], fks: [{ column: 'UserId', toTable: 'User' }, { column: 'RoleId', toTable: 'Role' }], indexes: [{ name: 'IX', columns: ['UserId'], unique: true }, { name: 'IX2', columns: ['RoleId'], unique: false }] }]);
  assert.deepEqual(mt[0].fks.map((f) => f.card), ['1:1', 'N:1'], 'migration: unique index = one-to-one, else many-to-one');
  const er = (fks, junction) => renderEr([{ name: 'P', change: '', columns: [{ name: 'UserId', type: '', change: '' }], pks: [], fks, indexes: [], junction }, { name: 'User', change: '', columns: [{ name: 'Id', type: '', change: '' }], pks: ['Id'], fks: [], indexes: [] }]);
  const ends = (svg) => [...svg.matchAll(/fill="var\(--accent\)"[^>]*>([1N])</g)].map((x) => x[1]);
  assert.deepEqual(ends(er([{ column: 'UserId', toTable: 'User', card: 'N:1' }])), ['N', '1'], 'ER line: N at the FK end, 1 at the referenced end');
  assert.deepEqual(ends(er([{ column: 'UserId', toTable: 'User', card: '1:1' }])), ['1', '1'], 'ER line: 1 and 1');
  assert.deepEqual(ends(er([{ column: 'UserId', toTable: 'User' }])), [], 'unknown relationship: no numbers');
  assert.ok(er([], ['User', 'Role']).includes('多對多'), 'link table marked in its box');
  assert.ok(resolveTables({ tables: [{ id: 't', name: 'P', columns: [{ name: 'UserId', key: 'FK → User（多對一）' }] }] }).tables[0].fks[0].toTable === 'User', 'hand-written key with a relationship still names the table');
}

// 兩個資料庫：tables[].database 分組、同名表 SCUser 各自一張圖、crossDbLinks
{
  const T = (id, database, db, cols) => ({ id, name: 'SCUser', database, db, access: '讀取', evidence: ['e.cs'], stations: ['s1'], columns: cols });
  const tbs = [
    T('t1', '申報庫', 'BaseContext', [{ name: 'Id', type: 'bigint', key: 'PK', meaning: 'm' }, { name: 'CardNo', type: 'nvarchar', meaning: 'm' }]),
    { id: 't0', name: 'CompanyEvent', database: '申報庫', db: 'TenantContext', access: '讀取', evidence: ['e.cs'], stations: ['s1'], columns: [{ name: 'SupervisorCode', type: 'nvarchar', meaning: 'm' }] },
    T('t2', '主管機關庫', 'AuthorityContext', [{ name: 'Id', type: 'bigint', key: 'PK', meaning: 'm' }, { name: 'AgencyCode', type: 'nvarchar', meaning: 'm' }]),
    { id: 't3', name: 'Tenant', database: '申報庫', db: 'BaseContext', access: '讀取', evidence: ['e.cs'], stations: ['s1'], columns: [{ name: 'Id', type: 'bigint', key: 'PK', meaning: 'm' }] },
  ];
  const XL = [{ from: '申報庫.CompanyEvent.SupervisorCode', to: '主管機關庫.SCUser.AgencyCode', text: '代碼相同', rule: 'R1' }];
  const g = { ...st0(), noTables: undefined, tables: tbs, crossDbLinks: XL };
  const r = check(diff2, g);
  assert.deepEqual([r.errors, r.warnings], [[], []], 'two databases, same-named SCUser: clean');
  assert.ok(check(diff2, { ...g, tables: [...tbs, { ...tbs[3], id: 't4', database: undefined }] }).errors.some((e) => e.includes('t4') && e.includes('database')), 'table without database among two databases');
  assert.ok(check(diff2, { ...g, crossDbLinks: [{ ...XL[0], to: '別的庫.X.Y' }] }).errors.some((w) => w.includes('別的庫')), 'crossDbLinks database not in tables is an error');
  const ht = buildHtml(diff2, g), d0 = ht.indexOf('>', ht.indexOf('id="data"')) + 1, data = JSON.parse(ht.slice(d0, ht.indexOf('</script>', d0)));
  const gr = data.guide.dbGroups;
  assert.deepEqual(gr.map((x) => [x.database, x.ids]), [['申報庫', ['t1', 't3', 't0']], ['主管機關庫', ['t2']]], 'one group per database, same DbContext adjacent');
  assert.ok(gr.every((x) => (x.svg.match(/>SCUser</g) || []).length === 1) && gr[0].svg.includes('CardNo') && !gr[0].svg.includes('AgencyCode') && gr[1].svg.includes('AgencyCode'), 'each diagram has its own SCUser');
  assert.ok(gr[0].svg.includes('<title>申報庫</title>') && gr[1].svg.includes('<title>主管機關庫</title>'), 'diagram titled by database');
  const md = buildMd(diff2, g);
  assert.ok(md.includes('### 申報庫') && md.includes('### 主管機關庫') && md.indexOf('### 申報庫') < md.indexOf('### 主管機關庫') && md.includes('#### SCUser'), 'guide.md sections by database');
  assert.ok(md.includes('### 跨資料庫的對應') && md.includes('| `申報庫.CompanyEvent.SupervisorCode` | `主管機關庫.SCUser.AgencyCode` | 代碼相同 | R1 r |'), 'guide.md crossDbLinks table');
}

// 這次 migration 的改動標在資料表上；同名表只標同一個 Migrations 資料夾的；schemaChanges.table 帶原因
{
  const mig = (id, p, tables) => ({ id, path: p, status: 'A', additions: 1, deletions: 0, generated: true, schema: { tables }, hunks: [{ id: id + '#1', header: '@@ -0,0 +1,1 @@', lines: [{ t: '+', s: 'x', n: 1, o: null }] }] });
  const C = (name, change) => ({ name, type: 'int', change });
  const dX = { ...diff2, files: [...diff2.files,
    mig('f3', 'src/Base/Migrations/20261204_A.cs', [{ name: 'Review', change: 'added', columns: [C('Id', 'added')], pks: ['Id'], fks: [], indexes: [] }, { name: 'SCUser', change: 'modified', columns: [C('Suspended', 'added'), C('Name', 'modified')], pks: [], fks: [], indexes: [] }])] };
  const tb = [
    { id: 't1', name: 'Review', database: 'A', from: { snapshot: 'src/Base/Migrations/BaseContextModelSnapshot.cs' }, columns: [{ name: 'Id', type: 'int', key: 'PK' }] },
    { id: 't2', name: 'SCUser', database: 'A', from: { snapshot: 'src/Base/Migrations/BaseContextModelSnapshot.cs' }, columns: [{ name: 'Id', type: 'int' }, { name: 'Name', type: 'int' }, { name: 'Suspended', type: 'int' }] },
    { id: 't3', name: 'SCUser', database: 'B', from: { snapshot: 'src/Authority/Migrations/AuthContextModelSnapshot.cs' }, columns: [{ name: 'Name', type: 'int' }] },
  ];
  const m = markChanges(JSON.parse(JSON.stringify(tb)), dX);
  assert.deepEqual(m.map((t) => t.change), ['added', 'modified', undefined], 'new table, changed table, same-named table in another database untouched');
  assert.deepEqual(m[1].columns.map((c) => c.change), [undefined, 'modified', 'added'], 'AddColumn green, AlterColumn orange');
  assert.deepEqual(erInput(m)[0].change, 'added', 'ER box of a new table is coloured');
  const SC = [{ db: 'A', table: 'review', change: '新表 Review', why: '留審核歷程', ifMissing: '審核頁壞掉', how: 'migration A' }];
  const g = { ...st0(), noTables: 'x', schemaChanges: SC, files: { ...st0().files, 'src/Base/Migrations/20261204_A.cs': { summary: 's', explain: 'e' } } };
  g.scenarios[0].stations[0].hunks.push('f3');
  assert.ok(check(dX, g).warnings.some((w) => w.includes('改了表 SCUser')) && !check(dX, g).warnings.some((w) => w.includes('改了表 Review')), 'changed table without a schemaChanges reason warns');
  const ht = buildHtml(dX, g);
  assert.ok(ht.includes('"reasons":[{"why":"留審核歷程","ifMissing":"審核頁壞掉"}]'), 'migration table carries its reason');
  const md = buildMd(dX, g);
  assert.ok(md.includes('- **原因**：留審核歷程') && md.includes('- **沒套用會怎樣**：審核頁壞掉'), 'guide.md: reason under the migration table');
  const md2 = buildMd(dX, { ...g, noTables: undefined, tables: tb.map((t) => ({ ...t, from: undefined, evidence: ['e'] })) });
  assert.ok(md2.includes('#### Review（新表）') && md2.includes('Suspended（新增）') && md2.includes('Name（修改）'), 'guide.md marks new tables and columns (name match without from)');
  // 用到的站: folded, spines then stations by scenario
  const app = fs.readFileSync(new URL('../templates/js-tabs.js', import.meta.url), 'utf8'), hl = fs.readFileSync(new URL('../templates/js-highlight.js', import.meta.url), 'utf8');
  const fn = new Function('G', hl.slice(hl.indexOf('var ESC'), hl.indexOf('function md(')) + 'function numbering(sc){var o={};sc.stations.forEach(function(s,i){o[s.id]=String(i+1)});return o;}\n'
    + app.slice(app.indexOf('function stationRef('), app.indexOf('function viewOverview(')) + app.slice(app.indexOf('function spineRef('), app.indexOf('// evidence of a claim')) + app.slice(app.indexOf('function usedBy('), app.indexOf('function viewTables(')) + '\nreturn usedBy;');
  const ub = fn({ scenarios: [{ id: 'a', title: '審核', stations: [{ id: 's1', title: 'S1' }] }, { id: 'b', title: '管理', stations: [{ id: 's2', title: 'S2' }] }], spines: [{ id: 'p1', title: 'P1' }] })(['s2', 'p1', 's1']);
  assert.ok(ub.startsWith('<details class="dbused"><summary>用到的站：2 站、1 條主線</summary>') && ub.indexOf('<b>主線</b>') < ub.indexOf('<b>管理</b>') && ub.indexOf('<b>管理</b>') < ub.indexOf('<b>審核</b>'), 'used-by: folded, spines first, grouped by scenario');
}

// 站的粒度、資料庫改動（schemaChanges）、檔案標籤
{
  const mk = (p, id) => ({ id, path: p, status: 'A', additions: 1, deletions: 0, generated: /migrations\//i.test(p), hunks: [{ id: id + '#1', header: '@@ -0,0 +1,1 @@', lines: [{ t: '+', s: 'x', n: 1, o: null }] }] });
  const dM = { ...diff, files: [...diff.files, mk('src/Migrations/20261204_AddX.cs', 'f2'), mk('src/Migrations/20261204_AddX.Designer.cs', 'f3'), mk('src/Migrations/AppContextModelSnapshot.cs', 'f4')] };
  const skipG = { skip: 'EF 產生的完整模型，內容與 Entity 相同', summary: 's' };
  const SC = { db: 'App', change: '新表 X', why: 'w', ifMissing: '登入會壞', how: 'migration 20261204', station: 's1' };
  const gM = (o = {}) => { const g = base(); g.scenarios[0].stations[0].hunks.push('f2'); return { ...g, files: { 'src/Migrations/20261204_AddX.cs': { summary: 's', explain: 'e' }, 'src/Migrations/20261204_AddX.Designer.cs': skipG, 'src/Migrations/AppContextModelSnapshot.cs': skipG }, schemaChanges: [SC], ...o }; };
  const E = (g) => check(dM, g).errors;
  assert.deepEqual(E(gM()), [], 'schemaChanges + skipped Designer/snapshot without explain: clean');
  assert.ok(E(gM({ schemaChanges: undefined })).some((e) => e.includes('缺 schemaChanges') && e.includes('references/migration.md')), 'migration main file without schemaChanges');
  assert.ok(E(gM({ schemaChanges: [{ ...SC, station: 'nope' }] })).some((e) => e.includes('"nope"')), 'schemaChanges station missing');
  assert.ok(E(gM({ schemaChanges: [{ db: 'App', change: 'x' }] })).some((e) => e.includes('ifMissing、how')), 'schemaChanges required fields');
  assert.ok(E(gM({ files: { ...gM().files, 'src/Migrations/AppContextModelSnapshot.cs': { summary: 's' } } })).some((e) => e.includes('explain')), 'generated file without skip still needs explain');
  assert.ok(E(gM({ files: { ...gM().files, 'src/Migrations/AppContextModelSnapshot.cs': { skip: 'x' } } })).some((e) => e.includes('summary')), 'skip still needs summary');
  const md = buildMd(dM, gM());
  assert.ok(md.includes('## 資料庫改動') && md.includes('| App | 新表 X | w | 登入會壞 | migration 20261204 | Station |'), 'guide.md schemaChanges table');
  assert.ok(buildHtml(dM, { title: 't', scenarios: base().scenarios, schemaChanges: [SC] }).includes('data-t="overview"'), 'schemaChanges alone shows the overview tab');
  // granularity: > 8 blocks warns, > 4 sub-stations warns
  const st = (id, parent) => ({ id, title: id, purpose: 'p', status: 'done', parent, hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }] });
  const W = (sts) => check(diff, { title: 't', scenarios: [{ id: 'sc1', stations: sts }] }).warnings;
  assert.ok(W([{ ...st('s1'), hunks: Array(9).fill('f1#1') }]).some((w) => w.includes('引用 9 個區塊')) && !W([{ ...st('s1'), hunks: Array(8).fill('f1#1') }]).some((w) => w.includes('區塊')), 'block warning above 8');
  assert.ok(W([st('s1'), ...[1, 2, 3, 4, 5].map((i) => st('s1' + i, 's1'))]).some((w) => w.includes('主站 s1 有 5 個子站')) && !W([st('s1'), ...[1, 2, 3, 4].map((i) => st('s1' + i, 's1'))]).some((w) => w.includes('子站')), 'sub-station warning above 4');
  // roles: check accepts the new names and the old 後端 Model; the page guesses by path in order
  assert.equal(check(diff, { ...base(), files: { 'a.js': { role: '後端 Model' } } }).errors.length, 0, 'old role name accepted');
  assert.equal(check(diff, { ...base(), files: { 'a.js': { role: 'Handler' } } }).errors.length, 0, 'new role name accepted');
  const jd = fs.readFileSync(new URL('../templates/js-diff.js', import.meta.url), 'utf8');
  const R = new Function('G', jd.slice(jd.indexOf('var ROLES = ['), jd.indexOf('function roleTag(')) + '\nreturn roleOf;');
  const roleOf = R({ files: { 'x/Old.cs': { role: '後端 Model' } } });
  const cases = [
    ['web/src/pages/a/AccountPage.tsx', '前端頁面'], ['web/src/pages/a/components/Grid.tsx', '前端元件'], ['web/src/components/Btn.tsx', '前端元件'],
    ['m/IntegrationEvent/Commands/SendMailCommand.cs', '跨模組契約'], ['m/Domain/Models/ScuserTenant.cs', '規則'], ['m/Domain/AuthorizedNaturalPersonPolicy.cs', '規則'],
    ['m/Application/Commands/X/CreateXCommandHandler.cs', 'Handler'], ['m/Application/Commands/X/CreateXCommand.cs', '後端 Command／Query'],
    ['m/Application/Models/XView.cs', 'API DTO'], ['m/Domain/Entities/CompanyEvent.cs', 'Entity'], ['m/Domain/Enums/Status.cs', 'Entity'],
    ['m/Services/MailService.cs', '後端 Service'], ['m/Tests/UnitTest/XHandlerTests.cs', '測試'], ['x/Old.cs', 'API DTO'],
    // other languages
    ['src/main/java/a/UserController.java', 'API 入口'], ['src/main/java/a/UserService.java', '後端 Service'], ['src/main/java/a/entity/User.java', 'Entity'],
    ['src/main/java/a/dto/UserResponse.java', 'API DTO'], ['src/test/java/a/UserServiceTest.java', '測試'], ['pom.xml', '設定／資料'],
    ['app/users/models.py', 'Entity'], ['app/users/views.py', 'API 入口'], ['app/users/serializers.py', 'API DTO'], ['app/tests/test_users.py', '測試'],
    ['app/alembic/versions/1a2b_add_user.py', '產生檔'], ['internal/user/handler.go', 'Handler'], ['internal/user/user_test.go', '測試'],
    ['app/models/user.rb', 'Entity'], ['db/migrate/20260101_add_users.rb', '產生檔'], ['spec/models/user_spec.rb', '測試'],
    ['app/Http/Controllers/UserController.php', 'API 入口'], ['resources/views/user.blade.php', '前端頁面'], ['app/Models/User.php', 'Entity'],
    ['src/app/user/user.component.ts', '前端元件'], ['api/user.proto', '跨模組契約'], ['go.sum', '產生檔'],
    ['src/handlers/user.rs', 'Handler'], ['src/models/user.rs', 'Entity'], ['src/schema.rs', '產生檔'], ['tests/api.rs', '測試'], ['Cargo.toml', '設定／資料'], ['Cargo.lock', '產生檔'],
    ['src/net/http_handler.cpp', 'Handler'], ['src/db/user_repository.hpp', '後端 Service'], ['src/util/parser_test.cc', '測試'], ['CMakeLists.txt', '設定／資料'], ['gen/msg.pb.h', '產生檔'],
    ['src/views/UserList.vue', '前端頁面'], ['src/components/UserCard.vue', '前端元件'], ['layouts/default.vue', '前端頁面'], ['app.vue', '前端頁面'],
    ['src/composables/useUser.ts', '前端 Service'], ['src/stores/user.ts', '前端 Service'], ['server/api/users.get.ts', 'API 入口'],
  ];
  const A = fs.readFileSync(new URL('../templates/js-layers.js', import.meta.url), 'utf8');
  const kindOf = new Function('G', A.slice(A.indexOf('var KINDS = ['), A.indexOf('function dirOf(')) + '\nreturn kindOf;')({});
  for (const [p, want] of [['app/users/models.py', '資料模型'], ['db/migrate/1_x.rb', '資料模型'], ['src/main/java/a/entity/User.java', '資料模型'],
    ['resources/views/user.blade.php', '前端'], ['app/Http/Controllers/UserController.php', '後端'], ['internal/user/handler.go', '後端'], ['templates/a.erb', '前端'],
    ['src/models/user.rs', '資料模型'], ['src/main.rs', '後端'], ['src/core/engine.cpp', '後端'], ['include/engine.hpp', '後端'], ['CMakeLists.txt', '後端'], ['Cargo.toml', '後端'],
    ['src/components/UserCard.vue', '前端'], ['src/stores/user.ts', '前端'], ['server/api/users.get.ts', '後端']])
    assert.equal(kindOf(p), want, 'kind of ' + p);
  for (const [p, want] of cases) assert.equal(roleOf({ path: p }), want, 'role of ' + p);
  const ck = fs.readFileSync(new URL('./check.mjs', import.meta.url), 'utf8');
  const names = new Function('return ' + /const ROLES = (\[[^\]]*\])/.exec(ck)[1])();
  assert.deepEqual(names, new Function('G', jd.slice(jd.indexOf('var ROLES = ['), jd.indexOf('var ROLE_C')) + '\nreturn ROLES.map(function (r) { return r[0]; });')(), 'check.mjs and js-diff.js ROLES match');
}

const md0 = buildMd(diff, base()), md1 = buildMd(diff, withLogic());
assert.ok(!md0.includes('## 邏輯與機制') && md1.includes('## 邏輯與機制') && md1.includes('### 邏輯導讀') && md1.includes('屬於：Station'));

// the tab is rendered client-side (only when G.logic is non-empty), so statically we can only check the template ships it
assert.ok(buildHtml(diff, withLogic()).includes('data-t="logic"'), 'html has logic tab');
assert.ok(buildHtml(diff, base()).includes('function markFormat('), 'html inlines markFormat for the format-only fold');

// output folders: one per branch, reused on re-collect, --new opens -N, an explicit dir stays pinned (what serve relies on)
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-selftest-'));
  const g = (...a) => execFileSync('git', a, { windowsHide: true, cwd: repo, stdio: ['ignore', 'pipe', 'ignore'] });
  const commit = (file, text) => { fs.writeFileSync(path.join(repo, file), text); g('add', '.'); g('commit', '-q', '-m', file); };
  const docs = path.join(repo, '.code-mentor', 'output', 'docs');
  const current = () => fs.readFileSync(path.join(repo, '.code-mentor', 'current'), 'utf8').trim();
  try {
    g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('config', 'core.autocrlf', 'false');
    commit('a.txt', 'a\n');
    g('branch', 'feature/a', 'main'); g('checkout', '-q', 'feature/a'); commit('b.txt', 'b\n');

    const a1 = collect({}, repo);
    assert.match(path.basename(a1.dir), /^feature-a-[0-9a-f]{6}$/, 'branch folder name');
    assert.equal(path.dirname(a1.dir), docs, 'under output/docs');
    assert.ok(a1.created && !a1.reused, 'first collect creates');
    assert.equal(current(), path.basename(a1.dir), 'current points to folder');
    assert.equal(fs.readFileSync(path.join(repo, '.code-mentor', '.gitignore'), 'utf8'), '*\n', 'gitignore');

    const guideA = path.join(a1.dir, 'guide.json');
    fs.writeFileSync(guideA, JSON.stringify({ ...JSON.parse(fs.readFileSync(guideA, 'utf8')), title: 'kept' }));
    const a2 = collect({}, repo);
    assert.equal(a2.dir, a1.dir, 're-collect reuses the folder');
    assert.ok(a2.reused && !a2.created, 're-collect overwrites, keeps guide');
    assert.equal(JSON.parse(fs.readFileSync(guideA, 'utf8')).title, 'kept', 'guide.json kept');
    assert.ok(a2.delta && !a2.delta.changed.length && !a2.delta.added.length, 'unchanged re-collect: empty delta');

    // update mode: a new file sorts first, so b.txt moves from f1 to f2; guide refs follow it by path
    const st = { id: 's1', hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }] };
    fs.writeFileSync(guideA, JSON.stringify({ ...JSON.parse(fs.readFileSync(guideA, 'utf8')), scenarios: [{ id: 'main', stations: [st] }] }));
    commit('a0.txt', 'x\n');
    const a2b = collect({}, repo);
    assert.deepEqual(a2b.delta.added, ['a0.txt'], 'delta lists the new file');
    const s1 = JSON.parse(fs.readFileSync(guideA, 'utf8')).scenarios[0].stations[0];
    assert.deepEqual([s1.hunks[0], s1.notes[0].hunk, s1.notes[0].line], ['f2#1', 'f2#1', 1], 'refs remapped by path');
    // a moved hunk (same lines, new numbers) shifts the note line; a removed file becomes gone:
    const prev = { files: [{ id: 'f1', path: 'p.ts', hunks: [{ header: '@@ -10,2 +10,2 @@', oldStart: 10, newStart: 10, lines: [{ t: '-', s: 'a' }, { t: '+', s: 'b' }, { t: ' ', s: 'c' }] }] }, { id: 'f2', path: 'q.ts', hunks: [] }] };
    const next = { files: [{ id: 'f1', path: 'p.ts', hunks: [{ header: '@@ -15,2 +15,2 @@', oldStart: 15, newStart: 15, lines: prev.files[0].hunks[0].lines }] }] };
    const dl = diffDelta(prev, next), gd = { scenarios: [{ stations: [{ hunks: ['f1#1', 'f2'], notes: [{ hunk: 'f1#1', line: 10, to: 11, see: 'f1#1:11' }] }] }] };
    remapGuide(gd, dl.map);
    assert.deepEqual([dl.moved, dl.removed], [['p.ts'], ['q.ts']], 'moved + removed lists');
    const nn = gd.scenarios[0].stations[0];
    assert.deepEqual([nn.hunks, nn.notes[0].line, nn.notes[0].to, nn.notes[0].see], [['f1#1', 'gone:f2'], 15, 16, 'f1#1:16'], 'line shift + gone');

    const a3 = collect({ new: true }, repo);
    assert.equal(path.basename(a3.dir), path.basename(a1.dir) + '-2', '--new opens -2');
    assert.ok(a3.created, '--new writes a fresh guide');
    assert.equal(collect({}, repo).dir, a3.dir, 'later collect reuses the newest copy');
    assert.equal(path.basename(collect({ new: true }, repo).dir), path.basename(a1.dir) + '-3', '--new again opens -3');

    // a slug-alike branch must not share the folder
    g('branch', 'feature-a', 'main'); g('checkout', '-q', 'feature-a'); commit('c.txt', 'c\n');
    const b = collect({}, repo);
    assert.notEqual(b.dir, a1.dir, 'feature-a vs feature/a: different folders');
    assert.match(path.basename(b.dir), /^feature-a-[0-9a-f]{6}$/);
    assert.ok(fs.existsSync(guideA), 'other branch folder untouched');

    // current now points to feature-a; a pinned dir must still build feature/a
    assert.equal(loadWork(repo).diff.branch, 'feature-a', 'default follows current');
    const r = runBuild({ dir: a1.dir, force: true }, repo);
    assert.ok(r.ok && fs.existsSync(path.join(a1.dir, 'index.html')), 'pinned build writes into its own folder');
    assert.equal(loadWork(repo, a1.dir).diff.branch, 'feature/a', 'pinned dir reads its own diff');
    assert.ok(!fs.existsSync(path.join(b.dir, 'index.html')), 'pinned build does not touch current folder');

    fs.writeFileSync(path.join(repo, '.code-mentor', 'current'), '..\n');
    assert.throws(() => workDir(repo), /無效/, 'current must be a single folder name');

    // station files: one file per station, merged by loadWork, errors for a wrong name, refs follow a re-collect
    g('checkout', '-q', 'feature/a');
    const nd = collect({}, repo).dir, guideN = path.join(nd, 'guide.json'); // newest copy of feature/a
    const sd = path.join(nd, 'stations'); fs.mkdirSync(sd, { recursive: true });
    const gj = JSON.parse(fs.readFileSync(guideN, 'utf8'));
    gj.scenarios = [{ id: 'main', stations: [{ id: 's1', title: 'T', hunks: ['f2#1'] }, { id: 's2', title: 'U', hunks: [] }] }]; gj.files = { 'b.txt': { summary: 'kept' } };
    fs.writeFileSync(guideN, JSON.stringify(gj));
    fs.writeFileSync(path.join(sd, 's1.json'), JSON.stringify({ purpose: 'from file', hunks: ['f2#1'], notes: [{ hunk: 'f2#1', line: 1, text: 'n1' }], files: { 'b.txt': { purpose: 'why b' } } }));
    fs.writeFileSync(path.join(sd, 's9.json'), '{}');
    fs.writeFileSync(path.join(sd, 's2.json'), '{ broken');
    const lw = loadWork(repo, nd), ms1 = lw.guide.scenarios[0].stations[0];
    assert.deepEqual([ms1.title, ms1.purpose, ms1.notes.length], ['T', 'from file', 1], 'station file fields merged into the station of the same id');
    assert.deepEqual(lw.guide.files['b.txt'], { summary: 'kept', purpose: 'why b' }, 'files entries merged field by field');
    assert.ok(lw.stationIssues.some((m) => m.includes('s9.json') && m.includes('沒有站')), 'unknown station id reported');
    assert.ok(lw.stationIssues.some((m) => m.includes('s2.json') && m.includes('JSON')), 'broken json reported, other files still merged');
    assert.ok(runCheck(repo, nd).text.includes('站檔 stations/s9.json'), 'check lists the station file problem as an error');
    const only = runCheck(repo, nd, 's2').text;
    assert.ok(only.includes('只列站 s2') && only.includes('stations/s2.json') && !only.includes('s9.json'), '--stations keeps only the messages about those stations');
    assert.equal(JSON.parse(fs.readFileSync(guideN, 'utf8')).scenarios[0].stations[0].purpose, undefined, 'merging does not rewrite guide.json');
    fs.rmSync(path.join(sd, 's9.json')); fs.rmSync(path.join(sd, 's2.json'));
    commit('a1.txt', 'y\n'); // a new file sorting before b.txt moves b.txt from f2 to f3
    collect({}, repo);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(sd, 's1.json'), 'utf8')).hunks, ['f3#1'], 'station file refs follow a re-collect');
    assert.deepEqual(JSON.parse(fs.readFileSync(guideN, 'utf8')).scenarios[0].stations[0].hunks, ['f3#1'], 'guide.json refs follow too');

    // a branch merged back into its base has nothing to compare: stop before writing; uncommitted work is still collected
    g('checkout', '-q', 'main'); g('branch', 'feature/m', 'main'); g('checkout', '-q', 'feature/m'); commit('m.txt', 'm\n');
    g('checkout', '-q', 'main'); g('merge', '-q', '--no-ff', 'feature/m', '-m', 'merge'); g('checkout', '-q', 'feature/m');
    const before = current();
    assert.throws(() => collect({}, repo), /沒有可比對的修改/, 'merged branch: empty diff throws');
    assert.equal(current(), before, 'empty diff: current unchanged');
    assert.ok(!fs.readdirSync(docs).some((n) => n.startsWith('feature-m-')), 'empty diff: no folder written');
    fs.writeFileSync(path.join(repo, 'u.txt'), 'u\n');
    assert.deepEqual(collect({}, repo).diff.files.map((f) => f.path), ['u.txt'], 'merged branch with uncommitted work');

    // every changed file ignored: same stop; --include-ignored keeps it
    fs.rmSync(path.join(repo, 'u.txt'));
    fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'skip.txt\n');
    g('checkout', '-q', '-b', 'feature/i', 'main'); fs.writeFileSync(path.join(repo, 'skip.txt'), 's\n'); g('add', '-f', 'skip.txt'); g('commit', '-q', '-m', 'skip');
    const kept = current();
    assert.throws(() => collect({}, repo), /都符合 \.gitignore[\s\S]*skip\.txt/, 'all files ignored throws');
    assert.equal(current(), kept, 'all ignored: current unchanged');
    assert.deepEqual(collect({ 'include-ignored': true }, repo).diff.files.map((f) => f.path), ['skip.txt'], '--include-ignored keeps it');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}
// readingOrders and shared are asked for once there are several flows
{
  const mk = (n, o = {}) => ({ title: 't', depth: '導讀', noTables: 'n/a', rules: [{ id: 'R1', rule: 'r', why: 'w' }], files: { 'a.js': { purpose: 'p' } },
    features: [{ title: 'F1', what: 'w', why: 'y', status: 'done', stations: ['s1'], spines: ['p1'] }, { title: 'F2', what: 'w', why: 'y', status: 'done', stations: ['s2'], spines: ['p2'] }],
    scenarios: [{ id: 'sc1', title: 'S', stations: [{ id: 's1', title: 'A', purpose: 'p', status: 'done', hunks: ['f1#1'], notes: [{ hunk: 'f1#1', line: 1, text: 'n' }] }, { id: 's2', title: 'B', purpose: 'p', status: 'done', hunks: ['f1'], notes: [{ hunk: 'f1#1', line: 2, text: 'n' }] }] }],
    spines: [{ id: 'p1', title: 'P1', steps: [{ does: 'x', station: 's1', ref: 'f1#1:1', writes: 'T' }].slice(0, n), failure: [{ leaves: 'x', ref: 'f1#1:1' }], recall: 'r', diagram: { nodes: [{ id: 'a', label: 'a' }] } },
      { id: 'p2', title: 'P2', steps: [{ does: 'x', station: 's2', ref: 'f1#1:1', writes: 'T' }, { does: 'y', station: 's1', ref: 'f1#1:1' }], failure: [{ leaves: 'x', ref: 'f1#1:1' }], recall: 'r', diagram: { nodes: [{ id: 'a', label: 'a' }] } }], ...o });
  const ws = (g) => check(diff, g).warnings;
  assert.ok(ws(mk(1)).some((w) => w.includes('2 條主線但沒有 readingOrders')), 'two spines without readingOrders warns');
  const RO = [{ id: 'verify', label: '確認需求', default: true, spines: ['p1', 'p2'] }, { id: 'maintain', label: '修改程式', spines: ['p2', 'p1'] }];
  assert.ok(!ws(mk(1, { readingOrders: RO })).some((w) => w.includes('readingOrders')), 'written readingOrders: no warning');
  assert.ok(!ws({ ...mk(1), spines: [mk(1).spines[0]], features: [mk(1).features[0]] }).some((w) => w.includes('readingOrders')), 'one spine: not asked for');
  assert.ok(!ws({ ...mk(1), depth: '概覽' }).some((w) => w.includes('readingOrders')), 'overview: not asked for');
  assert.ok(ws(mk(1)).some((w) => w.includes('站 s1') && w.includes('shared: true')), 'a station both features step on, not shared, warns');
  const g2 = mk(1); g2.scenarios[0].stations[0].shared = true;
  assert.ok(!ws(g2).some((w) => w.includes('站 s1') && w.includes('shared: true')), 'marked shared: no warning');
}
// block count, plain wording and the single purpose line
{
  const big = (n, o = {}) => st0({ hunks: Array(n).fill('f1#1'), ...o });
  assert.ok(check(diff2, big(13)).errors.some((e) => e.includes('超過 12 個')), '13 blocks in a station is an error');
  assert.ok(!check(diff2, big(12)).errors.some((e) => e.includes('區塊')) && check(diff2, big(12)).warnings.some((w) => w.includes('超過 8 個')), '9-12 blocks only warns');
  assert.ok(!check(diff2, { ...big(13), depth: '概覽' }).errors.some((e) => e.includes('區塊')), 'overview depth is not held to the block count');
  const wordy = (text, did) => ({ id: 's1', did, notes: Array(6).fill({ hunk: 'f1#1', line: 1, text }) });
  assert.match(wordingProblem(wordy('這是一個很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長很長的句子。')), /超過 60 字/, 'long sentences flagged');
  assert.equal(wordingProblem(wordy('短句。', '改了畫面和三個命令')), '', 'short sentences pass');
  assert.match(wordingProblem(wordy('短句。', '`A` `B` `C` `D` `E` 五個名稱')), /5 個程式名稱/, 'did full of identifiers flagged');
  const w = check(diff2, { ...st0(), files: {} }).warnings.filter((x) => x.includes('files.purpose'));
  assert.equal(w.length, 1, 'missing purposes are one warning, not one per file');
  assert.match(w[0], /^\d+ 個檔案缺少 files\.purpose/, 'the one line says how many');
}
// rewrapHtml: a saved page keeps its title, tabs and data and gets today's style and script
{
  const { rewrapHtml } = await import('./build-html.mjs');
  const old = '<!doctype html><html><head><title>T &amp; x</title><style>OLD-CSS</style></head><body><template id="tabs"><a>tab</a></template>'
    + '<script type="application/json" id="data">{"diff":{"files":[]},"guide":{"title":"T"}}</script><script>OLD-JS</script></body></html>';
  const now = rewrapHtml(old);
  assert.ok(now.includes('<title>T &amp; x</title>') && now.includes('<template id="tabs"><a>tab</a></template>'), 'rewrap keeps title and tabs');
  assert.ok(now.includes('{"diff":{"files":[]},"guide":{"title":"T"}}'), 'rewrap keeps the saved data as it is');
  assert.ok(!now.includes('OLD-CSS') && !now.includes('OLD-JS') && now.includes('function vwFileBox'), 'rewrap swaps in the current style and script');
  assert.equal(rewrapHtml('<html><body>not a report</body></html>'), null, 'a page without report data is not rewrapped');
}

console.log('selftest ok');
