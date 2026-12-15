// ---- app: header, tabs, views ----
var $main = document.getElementById('main'), $toc = document.getElementById('toc');
var ST = { done: ['done', '✅ 已完成'], unverified: ['unverified', '⚠️ 未驗證'], gap: ['gap', '❌ 缺口'] };
var CK = { why: '為什麼', good: '好處', risk: '風險', bug: '問題', what: MOD ? '做什麼' : '改了什麼', how: MOD ? '怎麼做' : '怎麼改', syntax: '語法／用法' };
var SRC = D.source || { mode: 'branch' };
// the tabs that have content, rendered by build-html.mjs (tabsHtml) into <template id="tabs">
var TABS_HTML = (document.getElementById('tabs') || {}).innerHTML || '';
var TABS = (TABS_HTML.match(/data-t="\w+"/g) || []).map(function (m) { return m.slice(8, -1); });
var units = [];
(G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { units.push({ s: s, sc: sc }); }); });
(G.mechanisms || []).forEach(function (m) { units.push({ s: m, mech: true }); });
function refFile(ref) { var r = resolve(ref); return r ? r.file : null; }
// 閱讀順序: guide.readingOrders lists spines only; features, scenarios and stations follow (orderedGuide, lib/order.mjs).
// Only the order changes: every id, number and card stays the same. The choice is kept in dg.order.
var READ_ORDERS = G.readingOrders || [];
var ORD = orderedGuide(G, lsGet('dg.order', ''));
function setOrder(id) { lsSet('dg.order', id); ORD = orderedGuide(G, id); cur = null; render(); }
function orderSwitch() {
  if (READ_ORDERS.length < 2) return '';
  var ro = READ_ORDERS.filter(function (o) { return o.id === ORD.id; })[0] || {};
  return '<div class="rdo"><span class="seg" role="group" aria-label="閱讀順序">' + READ_ORDERS.map(function (o) {
    return '<button type="button" data-order="' + h(o.id) + '" aria-pressed="' + (o.id === ORD.id) + '" title="' + h(o.why || '') + '">' + h(o.label || o.id) + '</button>';
  }).join('') + '</span>' + (ro.why ? '<span class="meta">' + inl(ro.why) + '</span>' : '') + '</div>';
}
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-order]'); if (b) setOrder(b.dataset.order); });
// station numbering: 1, 2, 2-a, 2-b ...
function numbering(sc) {
  var top = 0, sub = {}, nums = {}, topNo = {};
  (sc.stations || []).forEach(function (s) {
    if (!s.parent) { top++; topNo[s.id] = top; nums[s.id] = String(top); }
    else { var p = topNo[s.parent] || '?'; sub[s.parent] = (sub[s.parent] || 0) + 1; nums[s.id] = p + '-' + String.fromCharCode(96 + sub[s.parent]); }
  });
  return nums;
}
function refsOf(f) {
  var out = [];
  units.forEach(function (u) {
    if ((u.s.hunks || []).some(function (r) { var x = resolve(r); return x && x.file === f; })) out.push(u);
  });
  return out;
}
function notesFor(list) { return (list || []); }
function allNotesOf(f) {
  var o = [];
  units.forEach(function (u) { (u.s.notes || []).forEach(function (n) { var r = resolve(n.hunk); if (r && r.file === f) o.push(n); }); });
  return o;
}
function schemaHtml(f) {
  if (!f.schema) return '';
  return '<div class="schema">' + f.schema.tables.map(function (t) {
    return '<div><b>' + h(t.name) + '</b> <span class="chip neutral">' + h(t.change) + '</span>' + (t.seed ? ' <span class="meta">種子資料 ' + t.seed + ' 筆</span>' : '')
      + (t.columns.length ? colTable(t) : '') + '</div>';
  }).join('') + '</div>';
}
var CARD_TXT = { 'N:1': '多對一', '1:1': '一對一' }; // same as CARD_TXT in lib/efsnapshot.mjs
function junctionNote(t) { return t.junction ? '<div class="meta">關聯表：' + h(t.junction[0]) + ' 多對多 ' + h(t.junction[1]) + '</div>' : ''; }
function colTable(t) {
  return '<table class="cols"><tr><th>欄位</th><th>型別</th><th>Nullable</th><th>MaxLength</th><th>異動</th></tr>' + t.columns.map(function (c) {
    return '<tr><td><code>' + h(c.name) + '</code>' + (t.pks.indexOf(c.name) >= 0 ? ' PK' : '') + '</td><td>' + h(c.type) + '</td><td>' + (c.nullable == null ? '' : c.nullable ? '是' : '否') + '</td><td>' + (c.maxLength == null ? '' : c.maxLength) + '</td><td>' + h(c.change) + (c.from ? '（原 ' + h(c.from) + '）' : '') + '</td></tr>';
  }).join('') + (t.fks.length || t.indexes.length ? '<tr><td colspan="5" class="meta">' + t.fks.map(function (k) { return 'FK ' + h(k.column) + ' → ' + h(k.toTable) + (CARD_TXT[k.card] ? '（' + CARD_TXT[k.card] + '）' : ''); }).concat(t.indexes.map(function (x) { return (x.unique ? 'UNIQUE ' : '') + '索引 ' + h(x.name) + ' (' + h(x.columns.join(', ')) + ') ' + h(x.change); })).join('；') + '</td></tr>' : '') + '</table>';
}
function mappingHtml(f) {
  var g = (G.files || {})[f.path] || {};
  if (!(g.mapping || []).length) return '';
  return '<div class="schema"><b>Entity 設定 ↔ Migration 語法</b>' + g.mapping.map(function (m) {
    return '<div class="maprow"><div class="lk"><a href="javascript:void 0" data-see="' + h(m.from) + '">' + h(seeLabel(m.from)) + '</a> ↔ <a href="javascript:void 0" data-see="' + h(m.to) + '">' + h(seeLabel(m.to)) + '</a></div>' + md(m.text) + '</div>';
  }).join('') + '</div>';
}

// ---- views ----
function head() {
  var adds = 0, dels = 0, loc = 0; files.forEach(function (f) { adds += f.additions; dels += f.deletions; loc += f.loc || 0; });
  var mr = SRC.mr, what = SRC.mode === 'mr' ? 'MR !' + mr.iid : SRC.mode === 'range' ? D.target : D.target;
  var depth = G.depth || '導讀', dinfo = (G.depthInfo || {})[depth] || '';
  var scope = MOD ? '模組' : 'Diff', sinfo = MOD ? '範圍：模組，讀模組目前的完整檔案' : '範圍：Diff，讀這次的修改';
  var s = (G.draft ? '<div class="draft-bar" role="status">草稿：' + h(G.draft) + ' 站還沒寫，這不是完成的報告</div>' : '') + '<header class="top prose"><div class="eyebrow">Code Mentor</div><h1>' + h(G.title || (mr && mr.title) || 'Code Mentor') + '</h1>';
  if (MOD) {
    s += '<div class="meta">模組 ' + (SRC.paths || []).map(function (p) { return '<code>' + h(p) + '</code>'; }).join('、') + '（版本 ' + (SRC.at ? '<code>' + h(SRC.at) + '</code>' : '工作目錄') + '）　分支 <code>' + h(D.branch) + '</code>　' + h(D.date) + (D.uncommitted ? '　含未 commit 變更' : '') + '</div>';
    (SRC.mrs || []).forEach(function (m) { s += '<div class="meta">MR !' + h(m.iid) + ' ' + (m.url ? '<a href="' + h(m.url) + '">' + h(m.title || ('!' + m.iid)) + '</a>' : h(m.title || '')) + (m.author ? '　作者 ' + h(m.author) : '') + '</div>'; });
    if ((D.missing || []).length) s += '<div class="meta">已不存在的檔案：' + D.missing.map(function (p) { return '<code>' + h(p) + '</code>'; }).join('、') + '</div>';
  } else s += '<div class="meta">基準 <code>' + h(D.base) + '</code>（merge-base <code>' + h(D.baseline) + '</code>）→ ' + h(what) + '　分支 <code>' + h(D.branch) + '</code>　' + h(D.date) + (D.uncommitted ? '　含未 commit 變更' : '') + '</div>';
  if (mr) s += '<div class="meta">' + (mr.url ? '<a href="' + h(mr.url) + '">' + h(mr.title || ('!' + mr.iid)) + '</a>' : h(mr.title || '')) + (mr.author ? '　作者 ' + h(mr.author) : '') + (mr.target ? '　目標 <code>' + h(mr.target) + '</code>' : '') + '</div>';
  if (mr && mr.description) s += '<details class="commits"><summary>MR 說明</summary>' + md(mr.description) + '</details>';
  if (G.summary) s += '<div class="lead">' + inl(G.summary) + '</div>';
  s += '<div class="keyline"><span><b>' + files.length + '</b> 個檔案</span>' + (MOD ? '<span><b>' + loc + '</b> 行</span>' : '<span class="add">+' + adds + '</span><span class="del">−' + dels + '</span>') + (G.intent ? '<span>意圖：' + h(G.intent) + '</span>' : '') + ((D.ignored || []).length ? '<span title="' + h(D.ignored.join('\n')) + '">已排除 ' + D.ignored.length + ' 個 .gitignore 檔案</span>' : '') + '</div>';
  if ((D.commits || []).length) s += '<details class="commits"><summary>' + D.commits.length + ' 個 commit</summary><ul>' + D.commits.map(function (c) { return '<li><code>' + h(c.hash) + '</code> ' + h(c.subject) + '</li>'; }).join('') + '</ul></details>';
  s += '</header>';
  s += '<div class="tabbar"><nav class="tabs">' + TABS_HTML + '</nav><span class="depth-badge" data-depth="' + h(depth) + '" title="' + h(sinfo + '\n深度：' + depth + (dinfo ? '，' + dinfo : '')) + '">' + h(scope + ':' + depth + (G.draft ? '（草稿）' : '')) + '</span></div><div class="content" id="content"></div>';
  return s;
}
// ---- display settings panel (button at the bottom of the sidebar) ----
// text width: 'fill' = prose as wide as the diffs, 'read' = a readable measure
var TEXTW = lsGet('dg.textw', '') === 'read' ? 'read' : 'fill';
function applyTextW() { document.documentElement.classList.toggle('text-fill', TEXTW === 'fill'); }
applyTextW();
function sw(id, on, text, tip) {
  return '<label class="sw"' + (tip ? ' title="' + h(tip) + '"' : '') + '><span class="tx">' + text + '</span><input type="checkbox" role="switch" id="' + id + '"' + (on ? ' checked' : '') + '><i aria-hidden="true"></i></label>';
}
// a − value + stepper; clicking the value resets it
function sz(k, text, val, tip) {
  return '<div class="sz" title="' + h(tip) + '"><span>' + text + '</span><span class="ctl"><button type="button" data-sz="' + k + '" data-d="-1" aria-label="' + text + '變小">−</button><button type="button" class="v" data-sz="' + k + '" data-d="0" title="點一下還原">' + val + '</button><button type="button" data-sz="' + k + '" data-d="1" aria-label="' + text + '變大">+</button></span></div>';
}
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('[data-sz]'); if (!t) return;
  var d = +t.dataset.d;
  var k = t.dataset.sz;
  if (k === 'ui') setUi(d ? UI + d * 0.05 : 1); else if (k === 'noteop') setNoteOp(d ? NOTEOP + d * 0.1 : 1); else setCodeFs(d ? CODEFS + d : 14);
  t.parentNode.querySelector('.v').textContent = k === 'ui' ? Math.round(UI * 100) + '%' : k === 'noteop' ? Math.round(NOTEOP * 100) + '%' : CODEFS + 'px';
});
// the 預設收合 list stays open across panel re-renders while the page is open
var FR_OPEN = false;
document.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('frd')) FR_OPEN = e.target.open; }, true);
function panelHtml() {
  return '<div class="ph">Diff</div>'
    + (MOD ? '' : sw('set-sbs', VIEW.mode === 'sbs', '並排顯示', '關閉時為單欄'))
    + sw('set-full', VIEW.full, '顯示完整檔案', '關閉時只顯示註解附近的重點')
    + (FMT_TOTAL && !MOD ? sw('fmtck', VIEW.hideFmt, '隱藏格式化差異 <span class="n">' + FMT_TOTAL + ' 行</span>', '只改了換行、縮排、空白、單雙引號或結尾逗號的行不顯示；整段或整個檔案都是格式化時一起隱藏。有註解的地方不隱藏。') : '')
    // one row that opens the 12 role switches; the summary names what is folded now
    + '<details class="frd"' + (FR_OPEN ? ' open' : '') + '><summary title="選哪幾類檔案一開始就收合；切換時畫面上的同類檔案也馬上收合或展開。記在這個瀏覽器。"><span class="tx">預設收合</span><span class="n">' + h(Object.keys(FOLD_ROLES).join('、') || '無') + '</span></summary>'
    + ROLES.map(function (r, i) { return sw('set-fr-' + i, !!FOLD_ROLES[r[0]], '<span class="rt" style="--c:' + r[1] + '">' + h(r[0]) + '</span>', '打開：這類檔案馬上收合，以後開報告也收合；關閉：馬上展開'); }).join('') + '</details>'
    + '<div class="ph">說明區塊</div>'
    + '<div class="sz kset" title="程式碼中間的說明：顯示＝全部展開；收合＝只留標題，滑鼠移上去展開；隱藏＝不顯示。快捷鍵 i 依序切換。記在這個瀏覽器。"><span>顯示方式</span><span class="ctl" role="group" aria-label="說明區塊顯示方式">'
    + NOTE_MODES.map(function (m) { return '<button type="button" data-notes="' + m + '" aria-pressed="' + (NOTES === m) + '">' + NOTE_NAME[m] + '</button>'; }).join('') + '</span></div>'
    + sz('noteop', '透明度', Math.round(NOTEOP * 100) + '%', '說明區塊的不透明度，30%～100%；滑鼠移上去時恢復 100%')
    + '<div class="ph">文字大小</div>'
    + sz('ui', '介面文字', Math.round(UI * 100) + '%', '標題、說明、側欄、按鈕；不含程式碼')
    + sz('code', '所有程式碼', CODEFS + 'px', '一次調整所有 diff 的字級；工具列的 A− A+ 只調整單一檔案')
    + '<div class="ph">版面</div>'
    + sw('set-tb', VIEW.tb === 'compact', '精簡工具列', '底部浮動工具列只顯示符號，滑鼠停留看說明')
    + sw('set-textw', TEXTW === 'fill', '文字填滿寬度', '關閉時內容置中，最寬 1240px')
    + sw('set-stfold', STFOLD, '只展開目前的站', '依情境：開啟時只有讀到的那一站（含子站）是展開的，捲到下一站自動展開、前面的自動收合；關閉時全部展開，標題仍可點一下收合')
    + '<div class="ph">快捷鍵</div>'
    + '<div class="sz kset" title="一般版：方向鍵與 PageUp／PageDown；vim 版：h j k l f b。記在這個瀏覽器。"><span>按鍵</span><span class="ctl" role="group" aria-label="快捷鍵版本">'
    + ['std', 'vim'].map(function (k) { return '<button type="button" data-keys="' + k + '" aria-pressed="' + (KEYSET === k) + '">' + (k === 'vim' ? 'vim' : '一般') + '</button>'; }).join('')
    + '</span></div><button type="button" class="klink" data-keyhelp>查看快捷鍵（?）</button>';
}
// key set buttons: only their pressed state changes; rebuilding the panel here would make this same click
// look like a click outside the panel and close it
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('[data-keys],[data-keyhelp],[data-notes]'); if (!t) return;
  if (t.dataset.notes) { setNotes(t.dataset.notes); t.parentNode.querySelectorAll('[data-notes]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); }); return; }
  if (t.hasAttribute('data-keyhelp')) { keyHelp(true); return; }
  setKeys(t.dataset.keys);
  t.parentNode.querySelectorAll('[data-keys]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
});
function syncSeg() { var p = document.getElementById('dpnl'); if (p && !p.hidden) p.innerHTML = panelHtml(); }
function setPanel(open) {
  var p = document.getElementById('dpnl'), b = document.querySelector('[data-ui=set]'); if (!p) return;
  if (open) p.innerHTML = panelHtml();
  p.hidden = !open; b.setAttribute('aria-expanded', open ? 'true' : 'false');
}
document.addEventListener('click', function (e) {
  var t = e.target, set = document.getElementById('dset'); if (!set) return;
  if (t.closest && t.closest('[data-ui=set]')) setPanel(document.getElementById('dpnl').hidden);
  else if (!set.contains(t)) setPanel(false);
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setPanel(false); });
document.addEventListener('change', function (e) {
  var t = e.target, v = t.checked;
  if (t.id === 'set-sbs') setGlobalMode(v ? 'sbs' : 'inline');
  else if (t.id === 'set-full') {
    if (v && !window.confirm('所有已展開的區塊都會改成顯示完整檔案，長檔案會讓頁面變長、變慢。要繼續嗎？')) { t.checked = false; return; }
    setGlobalFull(v);
  } else if (t.id === 'set-tb') { VIEW.tb = v ? 'compact' : 'full'; lsSet('dg.tb', v ? 'compact' : ''); window.dispatchEvent(new Event('resize')); }
  else if (/^set-fr-\d+$/.test(t.id)) { var rk = ROLES[+t.id.slice(7)][0]; setFoldRole(rk, v); setRoleOpen(rk, !v); var fn = t.closest('details').querySelector('summary .n'); fn.textContent = Object.keys(FOLD_ROLES).join('、') || '無'; }
  else if (t.id === 'set-textw') { TEXTW = v ? 'fill' : 'read'; lsSet('dg.textw', v ? '' : 'read'); applyTextW(); }
  else if (t.id === 'set-stfold') { STFOLD = v; lsSet('dg.stfold', v ? '' : 'off'); if (cur === 'scenario') { cur = null; render(); } }
});

// ---- file labels: the file name, plus as many parent folders as it takes to tell same-named files apart ----
var FLABEL = (function () {
  var out = {}, segs = {}, depth = {};
  files.forEach(function (f) { segs[f.id] = f.path.split('/'); depth[f.id] = 1; });
  for (var round = 0; round < 50; round++) {
    var seen = {}, clash = false;
    files.forEach(function (f) { var k = segs[f.id].slice(-depth[f.id]).join('/'); (seen[k] = seen[k] || []).push(f); });
    Object.keys(seen).forEach(function (k) {
      if (seen[k].length < 2) return;
      seen[k].forEach(function (f) { if (depth[f.id] < segs[f.id].length) { depth[f.id]++; clash = true; } });
    });
    if (!clash) break;
  }
  files.forEach(function (f) { var s = segs[f.id], d = depth[f.id]; out[f.id] = { dir: s.slice(-d, -1).join('/'), name: s[s.length - 1] }; });
  return out;
})();
function fileLabel(f) { var l = FLABEL[f.id]; return (l.dir ? '<span class="pd">' + h(l.dir) + '/</span>' : '') + h(l.name); }
// folder vs file: a folder heading has a folder icon, a dim parent path and its own name in bold;
// a file under it has a file icon and only its name (the heading already says where it is)
var IC_DIR = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5h4l1.5 1.5h7.5v8h-13z"/></svg>';
var IC_FILE = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3"/></svg>';
function fileName(f) { return IC_FILE + '<span class="fn">' + h(f.path.slice(f.path.lastIndexOf('/') + 1)) + '</span>'; }
// shared: true = a part several features use, explained once under the first feature that needs it
var SHARED_CHIP = '<span class="chip neutral" title="好幾個功能共用的站，只在第一個用到它的功能裡講解">共用</span>';
function stationCard(u, nums, sc) {
  var s = u.s, d = document.createElement('section'), num = nums ? nums[s.id] : '';
  d.className = 'card'; d.id = (u.mech ? 'm-' : 's-') + s.id;
  var st = ST[s.status];
  var t = '<div class="prose"><h3>' + (num ? '<span class="num">' + h(num) + '</span>' : '') + (s.change ? '<span class="tag ' + h(s.change) + '">' + h(s.change) + '</span>' : '') + h(s.title || s.id) + (s.shared ? SHARED_CHIP : '') + (st ? '<span class="chip ' + st[0] + '">' + st[1] + '</span>' : '') + (u.mech ? '' : '<span class="hdr-r">' + qaBtn('s') + vwBox(s.id) + '</span>') + '</h3>';
  if (s.intuition) t += '<div class="intuition"><div class="ct">直覺</div>' + md(s.intuition) + '</div>';
  if (u.mech) { if (s.problem) t += '<div class="three"><div><b>問題</b> <span class="v">' + inl(s.problem) + '</span></div></div>'; if (s.text) t += md(s.text); }
  else {
    // one line stays inline next to its label; multi-line text (lists, paragraphs) renders as markdown-lite
    var v3 = function (x) { return /\n/.test(x) ? '<div class="v">' + md(x) + '</div>' : '<span class="v">' + inl(x) + '</span>'; };
    t += '<div class="three">' + (s.situation ? '<div><b>情境</b> ' + v3(s.situation) + '</div>' : '') + (s.purpose ? '<div><b>為了完成</b> ' + v3(s.purpose) + '</div>' : '') + (s.did ? '<div><b>我做了</b> ' + v3(s.did) + '</div>' : '') + '</div>';
  }
  if (s.chain) t += '<div class="chain"><div class="ct">呼叫鏈</div><div class="cg">' + chainRows(s.chain).map(function (r) {
    return '<div class="cc">' + h(r[0]).replace(/⇒.*$/, '<b class="cw">$&</b>') + '</div><div class="cn">' + inl(r[1]) + '</div>';
  }).join('') + '</div></div>';
  (s.callouts || []).forEach(function (c) { var k = CK[c.kind] ? c.kind : 'why'; t += '<div class="callout ' + k + '"><div class="ct">' + h(CK[k]) + (c.title ? '・' + h(c.title) : '') + '</div>' + md(c.text) + '</div>'; });
  t += '</div>'; d.innerHTML = t;
  if (u.mech && (s.svg || s.diagramFile)) { var fg = document.createElement('div'); fg.innerHTML = (s.svg ? erBox(s.svg) : '') + dfileLink(s); d.appendChild(fg); }
  // in a layer view a station only shows that layer's code; mechanisms always show all of theirs
  var notes = visibleNotes(s.notes), groups = [], seen = {};
  (s.hunks || []).forEach(function (ref) {
    if (!u.mech && !refInLayer(ref)) return;
    var r = resolve(ref); if (!r) return;
    var group = seen[r.file.id];
    if (!group) { group = { file: r.file, hunks: [], whole: false }; seen[r.file.id] = group; groups.push(group); }
    if (!r.hunk) group.whole = true;
    else if (group.hunks.indexOf(r.hunk.id) < 0) group.hunks.push(r.hunk.id);
  });
  groups.forEach(function (group) {
    var ownNotes = notes.filter(function (n) { var r = resolve(n.hunk); return r && r.file === group.file && (group.whole || !r.hunk || group.hunks.indexOf(r.hunk.id) >= 0); });
    var b = mkBlock(group.file.id, ownNotes, group.whole ? null : { hunks: group.hunks });
    if (b) d.appendChild(b);
  });
  return d;
}
// chain line → [code, note]: the note follows " // "; old chains aligned it with 3+ spaces, which CJK widths break
function chainRows(c) {
  return String(c).replace(/\s+$/, '').split('\n').map(function (l) {
    var m = /^(.*?\S)\s+\/\/\s?(.*)$/.exec(l) || /^(\s*\S.*?)\s{3,}(\S.*)$/.exec(l);
    return m ? [m[1], m[2].split(/\s{3,}/).join(' · ')] : [l, ''];
  });
}
// does a station have any code in the current layer?
function stationInLayer(s) { return LAYER === '整體' || (s.hunks || []).some(refInLayer); }
// A station id written in prose or a chain ("見 s1a") means nothing to the reader: turn it into a link that
// shows the station's number as the sidebar shows it ("站 1-a") and its title on hover. Code and diff blocks are left alone.
var ST_IDS = [];
(G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { if (s.id) ST_IDS.push(s.id); }); });
ST_IDS.sort(function (a, b) { return b.length - a.length; });
var ST_RE = ST_IDS.length ? new RegExp('(^|[^A-Za-z0-9_-])(' + ST_IDS.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')(?![A-Za-z0-9_-])', 'g') : null;
function linkStations(root) {
  if (!ST_RE || !root) return;
  var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) {
    var p = n.parentNode; return p && p.closest && !p.closest('a, code, .blk, script, style, textarea, select') && ST_RE.test(n.nodeValue) ? (ST_RE.lastIndex = 0, NodeFilter.FILTER_ACCEPT) : (ST_RE.lastIndex = 0, NodeFilter.FILTER_REJECT);
  } }), todo = [];
  while (w.nextNode()) todo.push(w.currentNode);
  todo.forEach(function (n) {
    var span = document.createElement('span');
    span.innerHTML = h(n.nodeValue).replace(ST_RE, function (m, pre, id) {
      var r = stationRef(id); if (!r) return m;
      return pre + '<a href="#scenario" class="stl" data-goto="s-' + h(id) + '" title="' + h(r.s.title || id) + '">站 ' + h(r.num) + '</a>';
    });
    var f = document.createDocumentFragment(); while (span.firstChild) f.appendChild(span.firstChild);
    n.parentNode.replaceChild(f, n);
  });
}
// 依情境: a group = a main station and its sub-stations. With STFOLD on (default; 顯示設定 → 只展開目前的站) only the group
// being read is open; the others are one title line each. Scrolling to a group opens it, and groups that scrolled out of
// view close again, unless the reader opened them by hand (TOUCH). The sidebar lists a group's sub-stations under their
// main station, shown while the group is open.
var STFOLD = lsGet('dg.stfold', '') !== 'off';
var GROUPS = {}, GROUP_OF = {}, TOUCH = {}, ACTIVE = '';
function eachSg(g, fn) { Array.prototype.forEach.call(document.querySelectorAll('.sg'), function (el) { if (el.dataset.g === g) fn(el); }); }
function cardOf(id) { return document.getElementById('s-' + id); }
function setCardShut(id, shut) {
  var c = cardOf(id); if (!c || !c.classList.contains('fold')) return;
  c.classList.toggle('shut', shut);
  var hd = c.querySelector('.prose>h3'); if (hd) hd.setAttribute('aria-expanded', String(!shut));
}
function groupShut(g) { return (GROUPS[g] || []).every(function (id) { var c = cardOf(id); return !c || c.classList.contains('shut'); }); }
function setGroup(g, open, touch) {
  eachSg(g, function (el) { el.classList.toggle('shut', !open); var b = el.querySelector('.sgc'); if (b) b.setAttribute('aria-expanded', String(open)); });
  if (!STFOLD && !touch) return; // with 只展開目前的站 off, only an explicit click folds the cards
  (GROUPS[g] || []).forEach(function (id) {
    if (open && !touch && vwHas(id)) return; // a station marked 已看 stays folded when the reader scrolls past it
    setCardShut(id, !open); if (touch) { if (open) TOUCH[id] = 1; else delete TOUCH[id]; }
  });
}
// 全部收合／展開 (the buttons above the list): every group, the way the reader asked, so auto-fold leaves them alone
function setAllGroups(open) { keepAnchor(null, function () { Object.keys(GROUPS).forEach(function (g) { setGroup(g, open, true); }); }); if (!open) { TOUCH = {}; window.scrollTo(0, 0); } spySoon(); }
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-stall]'); if (b) setAllGroups(b.dataset.stall === 'open'); });
// keep `el` where it is on screen while `fn` opens or closes things above it
function keepAnchor(el, fn) {
  var t0 = el ? el.getBoundingClientRect().top : 0; fn();
  if (el) { var d = el.getBoundingClientRect().top - t0; if (Math.abs(d) > 1) window.scrollBy(0, d); }
}
function openGroupOf(sid) { var g = GROUP_OF[sid]; if (g) setGroup(g, true, false); }
// the reader reached station `sid`: open its group, close the groups that are out of view
function autoGroup(sid) {
  var g = GROUP_OF[sid]; if (!g) return;
  if (!STFOLD) { eachSg(g, function (el) { el.classList.remove('shut'); }); return; }
  if (g === ACTIVE && !groupShut(g)) return;
  ACTIVE = g;
  var tb = document.querySelector('.tabbar'), top = tb ? tb.getBoundingClientRect().bottom : 0;
  keepAnchor(cardOf(sid), function () {
    setGroup(g, true, false);
    Object.keys(GROUPS).forEach(function (o) {
      var ids = GROUPS[o]; if (o === g || ids.some(function (id) { return TOUCH[id]; }) || groupShut(o)) return;
      var a = cardOf(ids[0]), z = cardOf(ids[ids.length - 1]);
      if (a && z && (z.getBoundingClientRect().bottom < top || a.getBoundingClientRect().top > window.innerHeight)) setGroup(o, false, false);
    });
  });
}
function toggleCard(c) {
  var id = c.id.slice(2), shut = !c.classList.contains('shut');
  setCardShut(id, shut); if (shut) delete TOUCH[id]; else TOUCH[id] = 1;
  spySoon();
}
document.addEventListener('click', function (e) {
  var hd = e.target.closest && e.target.closest('.card.fold>.prose>h3');
  if (hd && !e.target.closest('a,button,label,input')) { toggleCard(hd.parentNode.parentNode); return; }
  var b = e.target.closest && e.target.closest('[data-sg]'); if (!b) return;
  var g = b.dataset.sg, sg = b.parentNode, open = sg.classList.contains('shut');
  setGroup(g, open, true); spySoon();
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  var hd = e.target.closest && e.target.closest('.card.fold>.prose>h3');
  if (hd && e.target === hd) { e.preventDefault(); toggleCard(hd.parentNode.parentNode); }
});
function viewScenario() {
  var c = document.createDocumentFragment(), toc = '';
  var hint = layerHint(); if (hint) c.appendChild(hint);
  GROUPS = {}; GROUP_OF = {}; TOUCH = {}; ACTIVE = '';
  var first = '';
  var stools = document.createElement('div'); stools.className = 'tools';
  stools.innerHTML = '站：<button type="button" data-stall="close">全部收合</button><button type="button" data-stall="open">全部展開</button><span class="meta">' + (STFOLD ? '捲到哪一站就展開哪一站，其他自動收合' : '') + '</span>';
  c.appendChild(stools);
  ORD.scens.forEach(function (os) {
    var sc = os.sc, nums = numbering(sc), shown = os.stations.filter(stationInLayer);
    if (!shown.length) return;
    var shownIds = {}; shown.forEach(function (s) { shownIds[s.id] = 1; });
    var t = document.createElement('h2'); t.className = 'sc-title'; t.id = 'sc-' + sc.id; t.textContent = (sc.title || sc.id) + (sc.actor ? '（' + sc.actor + '）' : ''); c.appendChild(t);
    toc += '<div class="grp">' + h(sc.title || sc.id) + '</div>';
    var order = [], parts = {}, boxes = {};
    shown.forEach(function (s) {
      var gid = s.parent && shownIds[s.parent] ? s.parent : s.id;
      GROUP_OF[s.id] = gid;
      if (!GROUPS[gid]) {
        GROUPS[gid] = []; parts[gid] = { main: '', kids: '' }; order.push(gid); if (!first) first = gid;
        // one box per main station and its sub-stations: a folded main station hides its sub-stations, and the
        // toolbar's focus frame on a main station spans the whole box (report.css .stg)
        boxes[gid] = document.createElement('div'); boxes[gid].className = 'stg'; c.appendChild(boxes[gid]);
      }
      GROUPS[gid].push(s.id);
      var card = stationCard({ s: s }, nums, sc);
      card.classList.add('fold'); if (s.parent && gid !== s.id) card.classList.add('sub'); card.dataset.g = gid;
      var hd = card.querySelector('.prose>h3');
      if (hd) { hd.insertAdjacentHTML('afterbegin', '<span class="gcr" aria-hidden="true"></span>'); hd.tabIndex = 0; hd.setAttribute('role', 'button'); hd.title = '點一下收合／展開這一站'; }
      boxes[gid].appendChild(card);
      // number in its own column so a wrapped title lines up under the title, not under the number
      var a = '<a class="st' + (gid !== s.id ? ' sub' : '') + (vwHas(s.id) ? ' vw' : '') + '" href="#s-' + h(s.id) + '" data-jump="s-' + h(s.id) + '"><span class="tn">' + h(nums[s.id]) + '.</span><span>' + h(s.title || s.id) + '</span></a>';
      if (gid === s.id) parts[gid].main = a; else parts[gid].kids += a;
    });
    order.forEach(function (gid) {
      var p = parts[gid], shut = STFOLD && gid !== first;
      toc += p.kids ? '<div class="sg' + (shut ? ' shut' : '') + '" data-g="' + h(gid) + '">' + p.main + '<button type="button" class="sgc" data-sg="' + h(gid) + '" aria-expanded="' + !shut + '" title="收合／展開子站"></button><div class="sgk">' + p.kids + '</div></div>' : p.main;
    });
  });
  ACTIVE = first;
  toc = vwProgress() + toc;
  // 已看 stations start folded, whatever 只展開目前的站 says
  Object.keys(GROUP_OF).forEach(function (id) { if (!vwHas(id)) return; var cd = c.querySelector('#s-' + (window.CSS && CSS.escape ? CSS.escape(id) : id)); if (cd) { cd.classList.add('shut'); var hd = cd.querySelector('.prose>h3'); if (hd) hd.setAttribute('aria-expanded', 'false'); } });
  if (STFOLD) Object.keys(GROUPS).forEach(function (g) { if (g !== first) GROUPS[g].forEach(function (id) { var cd = c.querySelector('#s-' + (window.CSS && CSS.escape ? CSS.escape(id) : id)); if (cd) { cd.classList.add('shut'); var hd = cd.querySelector('.prose>h3'); if (hd) hd.setAttribute('aria-expanded', 'false'); } }); });
  if (!(G.scenarios || []).some(function (s) { return (s.stations || []).length; })) { var e = document.createElement('p'); e.className = 'empty'; e.textContent = '尚未定義情境站。'; c.appendChild(e); }
  return { node: c, toc: toc };
}
// ---- 資料表: the tables the feature reads or writes, changed or not ----
function dbCols(cols) {
  // four columns so the table fits the reading width: key and null sit under the name and type, state values under the meaning
  return '<div class="dbt"><table class="sp-t"><colgroup><col style="width:20%"><col style="width:17%"><col style="width:32%"><col style="width:31%"></colgroup><thead><tr><th>欄位</th><th>型別</th><th>意義</th><th>來源</th></tr></thead><tbody>' + cols.map(function (c) {
    var vals = c.values && typeof c.values === 'object' ? '<div class="dbv">' + Object.keys(c.values).map(function (k) { return '<span><code>' + h(k) + '</code> ' + h(c.values[k]) + '</span>'; }).join('') + '</div>' : '';
    var type = c.type ? '<code>' + h(c.type) + (c.maxLength != null && String(c.type).indexOf('(') < 0 ? '(' + h(c.maxLength) + ')' : '') + '</code>' : '';
    // this diff's migration: green = new column, orange = changed column (build: markChanges)
    var chg = c.change === 'added' ? ['ok', '新增'] : c.change === 'modified' ? ['warn', '修改'] : null;
    return '<tr><td><code' + (chg ? ' class="chg-' + chg[0] + '" title="這次 migration ' + chg[1] + '的欄位"' : '') + '>' + h(c.name) + '</code>' + (chg ? '<span class="chgt chg-' + chg[0] + '">' + chg[1] + '</span>' : '') + (c.key ? '<div class="dbk">' + h(c.key) + '</div>' : '') + '</td><td>' + type + (c.nullable == null ? '' : '<div class="dbk">' + (c.nullable ? '可為 null' : '必填') + '</div>') + '</td>'
      + '<td>' + (c.meaning ? inl(c.meaning) : c.comment ? '<span class="meta">' + h(c.comment) + '</span>' : '') + vals + ruleLinks(c.rule, '服務規則', 'dbr') + '</td><td>' + inl(c.source || '') + '</td></tr>';
  }).join('') + '</tbody></table></div>';
}
// 用到的站: folded by default (long lists hide the columns); open, spines first, then stations grouped by scenario
function usedBy(ids) {
  if (!ids.length) return '';
  var sps = [], byScen = [], nst = 0;
  ids.forEach(function (id) {
    var p = spineRef(id);
    if (p) { sps.push('<a href="#spine" data-gosp="p-' + h(id) + '">' + h(p.s.title || id) + '</a>'); return; }
    (G.scenarios || []).forEach(function (sc) {
      if (!(sc.stations || []).some(function (s) { return s.id === id; })) return;
      var r = stationRef(id), grp = byScen.filter(function (x) { return x.sc === sc; })[0];
      if (!grp) byScen.push(grp = { sc: sc, a: [] });
      grp.a.push('<a href="#scenario" data-goto="s-' + h(id) + '"><span class="num">' + h(r.num) + '</span>' + h(r.s.title || id) + '</a>'); nst++;
    });
  });
  var sum = [nst && nst + ' 站', sps.length && sps.length + ' 條主線'].filter(Boolean).join('、') || ids.length + ' 項';
  return '<details class="dbused"><summary>用到的站：' + sum + '</summary>'
    + (sps.length ? '<div class="ug"><b>主線</b><ul>' + sps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>' : '')
    + byScen.map(function (g) { return '<div class="ug"><b>' + h(g.sc.title || g.sc.id) + '</b><ul>' + g.a.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>'; }).join('') + '</details>';
}
function viewTables() {
  var c = document.createDocumentFragment(), toc = '';
  // one ER diagram per database (build: dbGroups); tables without a database form one group, as before
  var groups = G.dbGroups || [], multi = groups.length > 1 || (groups[0] && groups[0].database);
  var byTid = {}; (G.dbTables || []).forEach(function (t) { byTid[t.id] = t; });
  groups.forEach(function (gr, gi) {
    var er = document.createElement('section'); er.className = 'card'; er.id = 'tables-er' + (gi ? '-' + gi : '');
    var ttl = multi ? (gr.database || '未指定資料庫') + '：關聯圖' : '關聯圖';
    er.innerHTML = '<div class="prose"><h3>' + h(ttl) + '</h3><p class="meta">只畫用到的欄位與主鍵／外鍵。</p></div>' + erBox(gr.svg);
    c.appendChild(er); toc += '<a href="#' + er.id + '" data-jump="' + er.id + '">' + h(ttl) + '</a>';
  });
  var links = G.crossDbLinks || [];
  if (links.length) {
    var xl = document.createElement('section'); xl.className = 'card'; xl.id = 'tables-xdb';
    xl.innerHTML = '<div class="prose"><h3>跨資料庫的對應</h3><p class="meta">兩個資料庫之間沒有外鍵，靠程式對應的欄位。</p><table class="sp-t"><thead><tr><th>從</th><th>到</th><th>怎麼對應</th><th>規則</th></tr></thead><tbody>'
      + links.map(function (x) { return '<tr><td><code>' + h(x.from || '') + '</code></td><td><code>' + h(x.to || '') + '</code></td><td>' + inl(x.text || '') + '</td><td>' + ruleLinks(x.rule, '規則', 'dbr') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    c.appendChild(xl); toc += '<a href="#tables-xdb" data-jump="tables-xdb">跨資料庫的對應</a>';
  }
  groups.forEach(function (gr) {
    if (multi) {
      var hd = document.createElement('section'); hd.className = 'card'; hd.id = 'tables-db-' + gr.ids[0];
      hd.innerHTML = '<div class="prose"><h3>' + h(gr.database || '未指定資料庫') + '</h3><p class="meta">' + gr.ids.length + ' 張表</p></div>';
      c.appendChild(hd); toc += '<div class="grp">' + h(gr.database || '未指定資料庫') + '</div>';
    }
    gr.ids.forEach(function (id) { if (byTid[id]) tableCard(byTid[id]); });
  });
  function tableCard(t) {
    var d = document.createElement('section'); d.className = 'card dbtable'; d.id = 't-' + t.id;
    var name = t.table || t.name || t.entity || t.id, st = t.status === 'verified' ? ['done', '已驗證'] : t.status === 'unverified' ? ['unverified', '未驗證'] : null;
    var links = usedBy(t.stations || []);
    var used = (t.columns || []).filter(function (x) { return x.used || x.change; }), rest = (t.columns || []).filter(function (x) { return !x.used && !x.change; });
    var tchg = t.change === 'added' ? ['ok', '新表'] : t.change === 'modified' ? ['warn', '有改欄位'] : null;
    d.innerHTML = '<div class="prose"><h3><code' + (t.change === 'added' ? ' class="chg-ok"' : '') + '>' + h(name) + '</code>' + (tchg ? '<span class="chip ' + (tchg[0] === 'ok' ? 'done' : 'unverified') + '">' + tchg[1] + '</span>' : '') + (t.access ? '<span class="chip neutral">' + h(t.access) + '</span>' : '') + (st ? '<span class="chip ' + st[0] + '">' + st[1] + '</span>' : '') + '</h3><div class="three">'
      + (t.entity ? '<div><b>Entity</b> <span class="v"><code>' + h(t.entity) + '</code></span></div>' : '')
      + (t.database ? '<div><b>資料庫</b> <span class="v">' + h(t.database) + '</span></div>' : '')
      + (t.db ? '<div><b>DbContext</b> <span class="v">' + h(t.db) + '</span></div>' : '')
      + '</div>' + junctionNote(t) + links
      + (t.purpose ? md(t.purpose) : '')
      + (used.length ? dbCols(used) : '')
      + (rest.length ? '<details class="dbrest"><summary>其他 ' + rest.length + ' 個欄位</summary>' + dbCols(rest) + '</details>' : '') + '</div>';
    c.appendChild(d); toc += '<a href="#t-' + h(t.id) + '" data-jump="t-' + h(t.id) + '">' + h(name) + '</a>';
  }
  // the schema change of this diff, read from the migrations: not the same list as the tables the feature uses above
  if (G.erSvg) {
    var mg = document.createElement('section'); mg.className = 'card'; mg.id = 'tables-mig';
    mg.innerHTML = '<div class="prose"><h3>這次結構變更（由 migration 推出）</h3><p class="meta">和上面「這個功能用到的資料表」不同：這裡只列這次 migration 新增、修改或刪除的表與欄位。</p></div>' + erBox(G.erSvg) + (G.erTables || []).map(function (t) {
      // the reason comes from schemaChanges[].table (check warns when a changed table has none)
      var why = (t.reasons || []).map(function (x) { return (x.why ? '<div><b>原因</b> <span class="v">' + inl(x.why) + '</span></div>' : '') + (x.ifMissing ? '<div><b>沒套用會怎樣</b> <span class="v">' + inl(x.ifMissing) + '</span></div>' : ''); }).join('');
      return '<div class="prose"><b>' + h(t.name) + '</b> <span class="chip neutral">' + h(t.change) + '</span>' + junctionNote(t) + (why ? '<div class="three">' + why + '</div>' : '') + colTable(t) + '</div>';
    }).join('');
    c.appendChild(mg); toc += '<a href="#tables-mig" data-jump="tables-mig">這次結構變更</a>';
  }
  return { node: c, toc: toc };
}
// ---- 功能總覽: what the branch does and why, no code ----
var BIZ_RULES = G.rules || [];
var SCHEMA_CH = G.schemaChanges || [];
var HAS_OV = (G.features || []).length > 0 || BIZ_RULES.length > 0 || SCHEMA_CH.length > 0;
function ruleRef(id) { for (var i = 0; i < BIZ_RULES.length; i++) if (BIZ_RULES[i].id === id) return BIZ_RULES[i]; return null; }
function idList(v) { return v == null || v === '' ? [] : [].concat(v); }
// "為了／服務規則" links from a spine step or a column back to the rule it serves
// rule id -> true when a feature card holds its r-<id> anchor; other rules show as plain text, not a dead link
var RULE_HOME = null;
function ruleHome(id) {
  if (!RULE_HOME) { RULE_HOME = {}; (G.features || []).forEach(function (f) { featureRuleIds(f).forEach(function (x) { RULE_HOME[x] = true; }); }); }
  return RULE_HOME[id];
}
function ruleLinks(v, label, cls) {
  return idList(v).map(function (id) {
    var r = ruleRef(id), t = label + '：<span class="num">' + h(id) + '</span>' + h(r ? r.rule || '' : '');
    return '<div class="' + cls + '">' + (ruleHome(id) ? '<a href="#overview" data-go="r-' + h(id) + '">' + t + '</a>' : t) + '</div>';
  }).join('');
}
// "Table.Column" -> the 資料表 card holding that table (table/name/entity, case-insensitive)
function dataTable(s) {
  s = String(s); var k = s.lastIndexOf('.'), tn = (k > 0 ? s.slice(0, k) : s).toLowerCase(), out = null;
  (G.dbTables || []).forEach(function (t) { if (!out && [t.table, t.name, t.entity].some(function (x) { return x != null && String(x).toLowerCase() === tn; })) out = t; });
  return out;
}
function featureRuleIds(f) {
  var ids = idList(f.rules);
  if (ids.length) return ids;
  // Older guides have no feature.rules; infer only from the feature's spines.
  (f.spines || (f.spine ? [f.spine] : [])).forEach(function (pid) {
    var sp = spineRef(pid);
    if (sp) (sp.s.steps || []).forEach(function (step) { idList(step.rule).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); });
  });
  return ids;
}
function featureRuleRows(f) {
  var legacy = !f.requirement && !f.constraint && !f.support && !f.what && !f.why;
  return featureRuleIds(f).map(function (id) {
    var r = ruleRef(id);
    // cards with their own requirement text keep only the anchor, so links from spines and tables land on the card
    if (!legacy) return r ? '<span id="r-' + h(r.id) + '"></span>' : '';
    return r ? '<div class="rule" id="r-' + h(r.id) + '"><b>需求</b> <span class="v">' + inl(r.rule || '') + '</span></div>' : '<div class="rule"><b>需求</b> <span class="v">' + h(id) + '</span></div>';
  }).join('');
}
// 資料庫改動: every schema change, what breaks when it is not applied, and how to apply it
function schemaCard() {
  var d = document.createElement('section'); d.className = 'card'; d.id = 'ov-schema';
  d.innerHTML = '<div class="prose"><h3>資料庫改動</h3><p class="meta">程式要跑起來，下面每一項都要先套用到資料庫。</p><table class="sp-t"><thead><tr><th>資料庫</th><th>改動</th><th>原因</th><th>沒套用會怎樣</th><th>怎麼套用</th><th>站</th></tr></thead><tbody>'
    + SCHEMA_CH.map(function (x) {
      var r = x.station && stationRef(x.station);
      var st = r ? '<a href="#scenario" data-goto="s-' + h(x.station) + '"><span class="num">' + h(r.num) + '</span>' + h(r.s.title || x.station) + '</a>' : h(x.station || '');
      return '<tr><td>' + inl(x.db || '') + '</td><td>' + inl(x.change || '') + '</td><td>' + inl(x.why || '') + '</td><td>' + inl(x.ifMissing || '') + '</td><td>' + inl(x.how || '') + '</td><td>' + st + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  return d;
}
function stationRef(id) {
  var out = null;
  (G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { if (s.id === id) out = { s: s, num: numbering(sc)[id] }; }); });
  return out;
}
function viewOverview() {
  var c = document.createDocumentFragment(), toc = '';
  // Rules live in their feature card; legacy rule links keep their r-<id> anchors.
  if (SCHEMA_CH.length) { c.appendChild(schemaCard()); toc += '<a href="#ov-schema" data-jump="ov-schema">資料庫改動</a>'; }
  if ((G.features || []).length) toc += '<div class="grp">功能</div>';
  var top = document.createElement('section'); top.className = 'card'; top.id = 'ov-top';
  // summary already shows in the header above the tabs; only the need is added here
  if (G.need) { top.innerHTML = '<div class="prose"><h3>需求</h3>' + md(G.need) + '</div>'; c.appendChild(top); }
  ORD.feats.forEach(function (of) {
    var f = of.f, i = of.n - 1; // the feature keeps its own number and anchor in every reading order
    var d = document.createElement('section'); d.className = 'card feat'; d.id = 'ov-f' + (i + 1);
    var st = ST[f.status];
    var links = (f.stations || []).map(function (id) { var r = stationRef(id); return r ? '<a href="#scenario" data-goto="s-' + h(id) + '"><span class="num">' + h(r.num) + '</span>' + h(r.s.title || id) + '</a>' : ''; }).filter(Boolean).join('　');
    // the feature's spine comes first: read the whole path, then a station
    // every spine of the feature (spines[], or the older single spine), each its own link
    var sps = (f.spines || (f.spine ? [f.spine] : [])).map(spineRef).filter(Boolean).map(function (sp) { return '<a href="#spine" data-gosp="p-' + h(sp.s.id) + '"><span class="num">主線</span>' + h(sp.s.title || sp.s.id) + '</a>'; });
    if (sps.length) links = sps.join('　') + (links ? '　' + links : '');
    var rules = featureRuleRows(f);
    d.innerHTML = '<div class="prose"><h3><span class="num">' + (i + 1) + '</span>' + h(f.title || '') + (st ? '<span class="chip ' + st[0] + '">' + st[1] + '</span>' : '') + '</h3>' + rules + '<div class="three">'
      + (f.requirement ? '<div><b>需求</b> <span class="v">' + inl(f.requirement) + '</span></div>' : '')
      + (f.constraint ? '<div><b>設計約束</b> <span class="v">' + inl(f.constraint) + '</span></div>' : '')
      + (f.support ? '<div><b>開發配套</b> <span class="v">' + inl(f.support) + '</span></div>' : '')
      + (f.what ? '<div><b>能做什麼</b> <span class="v">' + inl(f.what) + '</span></div>' : '')
      + (f.why ? '<div><b>為什麼</b> <span class="v">' + inl(f.why) + '</span></div>' : '')
      + (links ? '<div><b>看 code</b> <span class="v">' + links + '</span></div>' : '') + '</div>'
      + (f.source ? '<p class="meta">來源：' + inl(f.source) + '</p>' : '') + '</div>';
    c.appendChild(d); toc += '<a href="#ov-f' + (i + 1) + '" data-jump="ov-f' + (i + 1) + '">' + (i + 1) + '. ' + h(f.title || '') + '</a>';
  });
  var list = function (title, xs) { return (xs || []).length ? '<div><b>' + title + '</b><ul>' + xs.map(function (x) { return '<li>' + inl(x) + '</li>'; }).join('') + '</ul></div>' : ''; };
  var rest = list('這次不做', G.outOfScope) + list('還不確定', G.unknowns);
  if (rest) { var e = document.createElement('section'); e.className = 'card'; e.id = 'ov-rest'; e.innerHTML = '<div class="prose"><h3>沒做的、不確定的</h3>' + rest + '</div>'; c.appendChild(e); toc += '<a href="#ov-rest" data-jump="ov-rest">沒做的、不確定的</a>'; }
  // the reading order, stated where the reader starts
  if (HAS_SP) { var rd = document.createElement('div'); rd.className = 'callout how'; rd.innerHTML = '<p><b>建議閱讀順序</b>：功能總覽 → <a href="#spine">主線</a>（每條約 5 分鐘，先看整條路）→ 依情境的站（需要細節時才往下讀）。</p>' + orderSwitch(); c.insertBefore(rd, c.firstChild); }
  else if (READ_ORDERS.length > 1) { var ro0 = document.createElement('div'); ro0.innerHTML = orderSwitch(); c.insertBefore(ro0.firstChild, c.firstChild); }
  return { node: c, toc: toc };
}
// ---- 主線: one per user action that writes data, from the button to the tables ----
var HAS_SP = (G.spines || []).length > 0;
function spineRef(id) { var out = null; (G.spines || []).forEach(function (s, i) { if (s.id === id) out = { s: s, n: i + 1 }; }); return out; }
// evidence of a claim: a link to the code line, or an "unverified" chip
function srcCell(x) {
  if (x.ref) return '<a href="javascript:void 0" data-see="' + h(x.ref) + '" class="src">' + h(x.ref) + '</a>';
  return x.unverified ? '<span class="chip unverified">未驗證</span>' : '';
}
// A built-in diagram, shrunk to fit; the 原始大小 button shows it 1:1 with a horizontal scrollbar.
// The button is removed after render when the diagram already fits (fitErs).
function erBox(svg) { return '<div class="er"><button type="button" class="rawbtn" data-raw="1" title="切換原始大小（可橫向捲動）／縮小到版面寬">原始大小</button>' + svg + '</div>'; }
function fitErs() {
  Array.prototype.forEach.call(document.querySelectorAll('.er'), function (e) {
    var sv = e.querySelector('svg'), b = e.querySelector('.rawbtn');
    if (sv && b && +sv.getAttribute('width') <= e.clientWidth) b.remove();
  });
}
// the detailed diagram (drawn with diagram-design, saved under diagrams/)
function dfileLink(s) {
  return s.diagramFile && diagLink(s.diagramFile) ? '<p class="dfile"><a href="' + h(s.diagramFile) + '" target="_blank" rel="noopener">開啟完整圖 ↗</a></p>' : '';
}
function viewSpine() {
  var c = document.createDocumentFragment(), toc = '';
  if (READ_ORDERS.length > 1) { var sw = document.createElement('div'); sw.innerHTML = orderSwitch(); c.appendChild(sw.firstChild); }
  ORD.spines.forEach(function (os) {
    var s = os.s, i = os.n - 1; // the spine keeps its own number in every reading order
    var d = document.createElement('section'); d.className = 'card spine'; d.id = 'p-' + s.id;
    var t = '<div class="prose"><h3><span class="num">' + (i + 1) + '</span>' + h(s.title || s.id) + '</h3>' + (s.text ? md(s.text) : '');
    if (s.svg || s.diagramFile) t += '<div class="ct">流程圖</div>' + (s.svg ? erBox(s.svg) : '') + dfileLink(s);
    var steps = s.steps || [];
    if (steps.length) {
      t += '<div class="ct">步驟</div><table class="sp-t fx"><colgroup><col style="width:2.6em"><col style="width:24%"><col><col style="width:25%"><col style="width:8.5em"></colgroup><thead><tr><th>#</th><th>檔案</th><th>做什麼</th><th>寫入</th><th>出處</th></tr></thead><tbody>'
        + steps.map(function (st, k) {
          var r = st.file && refFile(st.file), fname = r ? r.path.slice(r.path.lastIndexOf('/') + 1) : (st.file || '');
          var sr = st.station && stationRef(st.station);
          return '<tr><td class="n">' + (k + 1) + '</td><td>' + (r ? '<a href="#files/' + h(r.id) + '" title="' + h(r.path) + '"><code>' + h(fname) + '</code></a>' : h(fname))
            + (st.module ? '<div class="mod">' + h(st.module) + '</div>' : '') + '</td><td>' + inl(st.does || '')
            + (sr ? ' <a href="#scenario" data-goto="s-' + h(st.station) + '" class="go">→ 站 ' + h(sr.num) + '</a>' + (sr.s.shared ? ' <span class="chip neutral" title="這一站是共用零件，放在別的功能底下講解，跳過去是正常的">共用</span>' : '') : '') + ruleLinks(st.rule, '為了', 'forr') + '</td><td>'
            + (st.writes ? '<b class="wr">⇒ ' + h(st.writes) + '</b>' : '') + '</td><td>' + srcCell(st) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    if ((s.example || []).length) {
      t += '<div class="ct">一筆範例資料</div>' + (s.exampleCase ? '<p>' + inl(s.exampleCase) + '</p>' : '') + '<table class="sp-t fx"><colgroup><col style="width:20%"><col style="width:6.5em"><col><col style="width:24%"><col style="width:8.5em"></colgroup><thead><tr><th>表</th><th>新增／修改</th><th>這一列</th><th>串到</th><th>出處</th></tr></thead><tbody>'
        + s.example.map(function (r) { return '<tr><td><code>' + h(r.table) + '</code></td><td>' + h(r.op || '') + '</td><td>' + inl(r.row || '') + '</td><td>' + inl(r.link || '') + '</td><td>' + srcCell(r) + '</td></tr>'; }).join('') + '</tbody></table>';
    }
    if ((s.failure || []).length) {
      t += '<div class="ct">失敗路徑</div><table class="sp-t fx"><colgroup><col style="width:26%"><col><col style="width:30%"><col style="width:8.5em"></colgroup><thead><tr><th>哪一步失敗</th><th>會留下什麼</th><th>怎麼補救</th><th>出處</th></tr></thead><tbody>'
        + s.failure.map(function (f) { return '<tr><td>' + inl(f.when || '') + '</td><td>' + inl(f.leaves || '') + '</td><td>' + inl(f.fix || '') + '</td><td>' + srcCell(f) + '</td></tr>'; }).join('') + '</tbody></table>';
    }
    if (s.recall) t += '<details class="recall"><summary><b>重述題</b>：' + inl(s.recall) + '</summary>' + (s.recallAnswer ? md(s.recallAnswer) : '<p>回到上面的步驟表與範例資料對答案。</p>') + '</details>';
    d.innerHTML = t + '</div>';
    c.appendChild(d); toc += '<a href="#p-' + h(s.id) + '" data-jump="p-' + h(s.id) + '">' + (i + 1) + '. ' + h(s.title || s.id) + '</a>';
  });
  return { node: c, toc: toc };
}
var lgOff = null; // detaches the logic tab's scroll/resize listeners when the view is rebuilt
function viewLogic() {
  var c = document.createDocumentFragment(), toc = '', secs = G.logic || [], stepEls = [], mechs = G.mechanisms || [];
  // the mechanisms come first: plain station cards, outside the step scrolling below
  var both = mechs.length && secs.length;
  if (both) toc += '<div class="grp">機制</div>';
  mechs.forEach(function (m) { c.appendChild(stationCard({ s: m, mech: true })); toc += '<a href="#m-' + h(m.id) + '" data-jump="m-' + h(m.id) + '">' + h(m.title || m.id) + '</a>'; });
  if (!secs.length) {
    if (!mechs.length) { var e = document.createElement('p'); e.className = 'empty'; e.textContent = '沒有邏輯與機制說明。'; c.appendChild(e); }
    return { node: c, toc: toc };
  }
  if (both) toc += '<div class="grp">邏輯導讀</div>';
  var sc0 = (G.scenarios || [])[0], hd = document.createElement('p'); hd.className = 'meta';
  hd.innerHTML = '跟著情境：' + (G.summary ? inl(G.summary) : h(sc0 ? (sc0.title || sc0.id) : '')); c.appendChild(hd);
  secs.forEach(function (sec) {
    var own = null, ownSc = null;
    (G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { if (s.id === sec.station) { own = s; ownSc = sc; } }); });
    var d = document.createElement('section'); d.className = 'card'; d.id = 'l-' + sec.id;
    var pre = own ? '<a href="#scenario" data-goto="s-' + h(own.id) + '" title="跳到依情境的這一站"><span class="num">' + h(numbering(ownSc)[own.id]) + '</span>' + h(own.title || own.id) + '</a>　' : '';
    var row = function (k, v) { return v ? '<div><b>' + k + '</b> <span class="v">' + inl(v) + '</span></div>' : ''; };
    var t = '<div class="prose"><h3>' + pre + h(sec.question || sec.id) + '</h3><div class="three">' + row('情境', sec.situation) + row('輸入', sec.input) + '</div></div>';
    d.innerHTML = t;
    var side = document.createElement('div'), left = document.createElement('div'), panel = document.createElement('div');
    side.className = 'lg-side'; left.className = 'lg-steps'; panel.className = 'lg-stick'; side.appendChild(left); side.appendChild(panel);
    var group = [];
    (sec.steps || []).forEach(function (st, i) {
      var box = document.createElement('div'); box.className = 'lg-step';
      box.innerHTML = '<h4><span class="num">' + (i + 1) + '</span>' + h(st.title || '') + '<span class="lg-pin">已固定・再點解除</span></h4>' + md(st.text || '') + '<div class="lg-slot"></div>';
      left.appendChild(box);
      var b = mkBlock(st.hunk, [{ hunk: st.hunk, line: st.line, to: st.to, side: st.side, kind: st.kind, text: st.title || '', step: i + 1 }]);
      if (b) panel.appendChild(b);
      group.push({ box: box, b: b });
    });
    if (group.length) d.appendChild(side);
    group.sec = d; group.pin = -1;
    // click pins a step: scrolling no longer switches it, so the diff on the right can be read; click again to release
    group.forEach(function (s, i) {
      s.box.addEventListener('click', function (e) {
        if (mq.matches || e.target.closest('a') || String(window.getSelection())) return;
        group.pin = group.pin === i ? -1 : i; pickStep();
      });
    });
    var tail = '<div class="prose"><div class="three">' + row('結果', sec.result) + row('交給誰', sec.handoff) + row('失敗時', sec.failure) + '</div></div>';
    d.insertAdjacentHTML('beforeend', tail);
    c.appendChild(d); stepEls.push(group);
    toc += '<a href="#l-' + h(sec.id) + '" data-jump="l-' + h(sec.id) + '">' + h(sec.question || sec.id) + '</a>';
  });
  var mq = window.matchMedia('(max-width:900px)'), raf = 0;
  // room below the last section so its last step can still reach the trigger line
  var pad = document.createElement('div'); pad.className = 'lg-end'; c.appendChild(pad);
  function layout() {
    stepEls.forEach(function (g) { g.forEach(function (s) {
      if (!s.b) return;
      var dest = mq.matches ? s.box.lastChild : s.b._panel; if (s.b.parentNode !== dest) dest.appendChild(s.b);
    }); });
    pickStep();
  }
  // active step = the last one whose top has passed a line at 1/3 of the viewport (a pinned step wins);
  // a pin is released once its section leaves the viewport
  function pickStep() {
    raf = 0; var vh = window.innerHeight, y = vh / 3;
    stepEls.forEach(function (g) {
      if (g.pin >= 0) { var sr = g.sec.getBoundingClientRect(); if (sr.bottom < 0 || sr.top > vh) g.pin = -1; }
      var best = 0;
      if (g.pin >= 0) best = g.pin;
      else g.forEach(function (s, i) { if (s.box.getBoundingClientRect().top <= y) best = i; });
      g.forEach(function (s, i) {
        s.box.classList.toggle('is-active', i === best); s.box.classList.toggle('is-pinned', i === g.pin);
        if (s.b) s.b.style.display = mq.matches || i === best ? '' : 'none';
      });
    });
  }
  stepEls.forEach(function (g) { g.forEach(function (s) { if (s.b) s.b._panel = s.b.parentNode; }); });
  function onScroll() { if (!raf) raf = requestAnimationFrame(pickStep); }
  window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', onScroll);
  if (mq.addEventListener) mq.addEventListener('change', layout);
  lgOff = function () { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (mq.removeEventListener) mq.removeEventListener('change', layout); lgOff = null; };
  setTimeout(layout, 0); // after the node is attached, so rects are real
  return { node: c, toc: toc };
}
var FSORT = lsGet('dg.fsort', 'kind');
var KINDS = ['前端', '後端', '資料模型', '其他'];
// '資料庫' is the pre-0.1.116 name of '資料模型'
function normKind(k) { return k === '資料庫' ? '資料模型' : k; }
function globRe(g) { return new RegExp('^' + g.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0001/g, '.*') + '$'); }
var KIND_RULES = [];
Object.keys(G.kinds || {}).forEach(function (k) { var nk = normKind(k); if (KINDS.indexOf(nk) >= 0) (G.kinds[k] || []).forEach(function (g) { KIND_RULES.push([globRe(g), nk]); }); });
var KCACHE = {};
function kindOf(p) { return KCACHE[p] || (KCACHE[p] = kindOf0(p)); }
// order: files[path].kind > guide.kinds globs > built-in path/extension guess
function kindOf0(p) {
  var fk = normKind(((G.files || {})[p] || {}).kind); if (KINDS.indexOf(fk) >= 0) return fk;
  var lp = p.toLowerCase(), ext = lp.slice(lp.lastIndexOf('.') + 1);
  for (var i = 0; i < KIND_RULES.length; i++) if (KIND_RULES[i][0].test(lp)) return KIND_RULES[i][1];
  // data model: only explicit names, no loose "model"/"configuration" substrings (useModelForm.ts, ServiceConfiguration.cs)
  if (/\.(models?|schema|types)\.(ts|tsx|js|mjs|cjs)$/.test(lp) || /(^|\/)(models?|dtos?|entit(y|ies))\//.test(lp) || /(dto|views|entity)\.cs$/.test(lp)
    || /(dto|entity)\.(java|kt|scala)$/.test(lp) || /(^|\/)(models|schemas)\.py$|_model\.(go|py)$|(^|\/)(models?|schema)\.rs$/.test(lp)
    || /(^|\/)configurations\/[^/]*configuration\.cs$/.test(lp)) return '資料模型';
  if (/(^|\/)migrations?\//.test(lp) || /(^|\/)db\/migrate\/|(^|\/)alembic\/versions\/|(^|\/)db\/schema\.rb$/.test(lp)
    || /modelsnapshot|dbcontext/.test(lp) || /^(sql|edmx|dbml|prisma)$/.test(ext) || /(^|\/)prisma\//.test(lp)) return '資料模型';
  if (/^(js|mjs|cjs|ts)$/.test(ext) && /(^|\/)(server|backend|api|routes|controllers|middlewares?|functions)\//.test(lp)) return '後端';
  // server-side templates render the UI even though the extension is a back-end language
  if (/\.blade\.php$/.test(lp)) return '前端';
  if (/^(js|jsx|mjs|cjs|ts|tsx|vue|svelte|astro|css|scss|sass|less|html|htm|cshtml|razor|erb|ejs|hbs|pug|twig|jsp|dart|swift|svg|png|jpe?g|gif|ico|woff2?)$/.test(ext)) return '前端';
  if (/^(cs|vb|fs|csproj|sln|java|kt|kts|scala|groovy|go|py|php|rb|rs|ex|exs|erl|clj|c|cc|cpp|cxx|h|hh|hpp|hxx|zig|nim|d|cmake)$/.test(ext) || /(^|\/)(cmakelists\.txt|cargo\.toml|build\.rs)$/.test(lp)) return '後端';
  return '其他';
}
function dirOf(p) { return p.indexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '(root)'; }

// ---- layer views: 整體／前端／後端／資料模型 ----
// a data-model file also belongs to the side its extension says (front-end model files show under 前端)
function sideOf(p) { return /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/i.test(p) ? '前端' : '後端'; }
function inLayer(p, layer) {
  var k = kindOf(p);
  if (layer === '整體') return true;
  if (layer === '資料模型') return k === '資料模型';
  return k === layer || (k === '資料模型' && sideOf(p) === layer);
}
function refInLayer(ref) { var f = refFile(ref); return !!f && inLayer(f.path, LAYER); }
var LAYER_N = {};
['前端', '後端', '資料模型'].forEach(function (l) { LAYER_N[l] = files.filter(function (f) { return inLayer(f.path, l); }).length; });
var HAS_DETAIL = units.some(function (u) { return (u.s.notes || []).some(function (n) { return n.tier === 'detail'; }); });
var LAYERS = ['整體'].concat(G.depth === '概覽' ? [] : ['前端', '後端', '資料模型'].filter(function (l) { return LAYER_N[l]; }));
var LAYER = lsGet('dg.layer', '整體');
if (LAYERS.indexOf(LAYER) < 0) LAYER = '整體'; // a value saved by another report that this one does not have
// 整體 shows core notes only; a layer view adds the detail notes
function visibleNotes(list) { return (list || []).filter(function (n) { return LAYER !== '整體' || (n.tier || 'core') === 'core'; }); }
function layerSelect() {
  if (LAYERS.length < 2) return '';
  return '<label class="layer" title="檢視：' + LAYER + '\n整體：全部檔案、核心說明。前端／後端／資料模型：只看那一部分，加上細部說明"><select id="layer" aria-label="檢視範圍">'
    + LAYERS.map(function (l) { return '<option value="' + l + '"' + (l === LAYER ? ' selected' : '') + '>' + l + (l === '整體' ? '' : '（' + LAYER_N[l] + ' 檔）') + '</option>'; }).join('') + '</select></label>';
}
function layerHint() {
  if (LAYER === '整體' || HAS_DETAIL) return null;
  var p = document.createElement('p'); p.className = 'layer-hint';
  p.textContent = '這份報告沒有細部說明，重新產生後才有。目前只顯示「' + LAYER + '」的檔案與核心說明。';
  return p;
}
function setLayer(l) {
  LAYER = LAYERS.indexOf(l) >= 0 ? l : '整體'; lsSet('dg.layer', LAYER === '整體' ? '' : LAYER);
  var s = document.getElementById('layer'); if (s) { s.value = LAYER; s.parentNode.title = s.parentNode.title.replace(/^檢視：[^\n]*/, '檢視：' + LAYER); }
  cur = null; render();
}
document.addEventListener('change', function (e) { if (e.target.id === 'layer') { setLayer(e.target.value); window.scrollTo(0, 0); } });
// a link to something the current layer hides: go back to 整體 first
function showAll() { if (LAYER === '整體') return false; setLayer('整體'); return true; }

// ---- 看不懂: copy a pointer to the note so the reader can paste it back into the chat ----
function noteRef(btn) {
  var card = btn.closest('.card'), blk = btn.closest('.blk'), nb = btn.closest('.nb');
  var where = '', f = blk && byId[blk.dataset.file];
  if (card && /^s-/.test(card.id)) {
    var sid = card.id.slice(2), st = null, sc0 = null;
    (G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { if (s.id === sid) { st = s; sc0 = sc; } }); });
    if (st) where = '第 ' + numbering(sc0)[sid] + ' 站「' + (st.title || sid) + '」（' + sid + '）';
  } else if (card && /^m-/.test(card.id)) where = '機制「' + ((G.mechanisms || []).filter(function (m) { return 'm-' + m.id === card.id; })[0] || {}).title + '」（' + card.id.slice(2) + '）';
  else if (card && /^l-/.test(card.id)) where = '邏輯導讀「' + ((G.logic || []).filter(function (l) { return 'l-' + l.id === card.id; })[0] || {}).question + '」（' + card.id.slice(2) + '）';
  else where = '依檔案';
  var txt = nb ? nb.cloneNode(true) : null; if (txt) { Array.prototype.forEach.call(txt.querySelectorAll('.nk,.xref'), function (x) { x.remove(); }); }
  var gist = txt ? txt.textContent.replace(/\s+/g, ' ').trim() : '';
  if (gist.length > 40) gist = gist.slice(0, 40) + '…';
  // three lines: which report (a new chat must not rely on .code-mentor/current), which note and code, which text
  var scope = (MOD ? '模組' : 'Diff') + ':' + (G.depth || '導讀');
  return '看不懂：報告 ' + (G.workDir || '（未記錄，請告訴 AI 報告資料夾）') + '（' + scope + '）\n'
    + where + ' ' + (f ? f.path : '') + ' ' + btn.dataset.q + (gist ? '\n說明開頭：「' + gist + '」' : '');
}
function copyText(s, done) {
  function legacy() {
    var ta = document.createElement('textarea'); ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); done(ok);
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(s).then(function () { done(true); }, legacy); else legacy();
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('.nq'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  var s = noteRef(b);
  copyText(s, function (ok) {
    var old = b.textContent; b.textContent = ok ? '已複製，貼回對話即可' : '複製失敗'; b.classList.add('ok');
    if (!ok) window.prompt('複製這段文字，貼回對話：', s);
    setTimeout(function () { b.textContent = old; b.classList.remove('ok'); }, 2200);
  });
});
// ---- 已看: a station the reader has finished. Per report (the key carries the report folder), so it is kept even
// though per-report state is otherwise not stored. The value is a fingerprint of the station's code: when a later
// collect changes that code, the mark no longer matches and the station shows 「看過後有變更」 instead. ----
// Kept only when served (serve = the reader's working copy). A file opened directly is a quick read: its marks last
// until the tab is closed.
var VW_KEY = 'dg.vw.' + (G.workDir || location.pathname), VW_KEEP = /^https?:$/.test(location.protocol);
var VW = (function () { if (!VW_KEEP) return {}; try { return JSON.parse(lsGet(VW_KEY, '{}')) || {}; } catch (e) { return {}; } })();
var VW_ST = {}; (G.scenarios || []).forEach(function (sc) { (sc.stations || []).forEach(function (s) { VW_ST[s.id] = s; }); });
var VW_FP = {};
function vwFp(id) {
  if (VW_FP[id]) return VW_FP[id];
  var s = VW_ST[id], t = '', x = 5381;
  ((s && s.hunks) || []).forEach(function (ref) {
    var r = resolve(ref); if (!r) return;
    t += r.file.path + '\n'; (r.hunk ? [r.hunk] : r.file.hunks).forEach(function (hk) { hk.lines.forEach(function (l) { t += l.t + l.s + '\n'; }); });
  });
  for (var i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0;
  return (VW_FP[id] = (x >>> 0).toString(36));
}
function vwHas(id) { return VW[id] != null && VW[id] === vwFp(id); }
function vwChanged(id) { return VW[id] != null && VW[id] !== vwFp(id); }
function vwBox(id) {
  return '<label class="vwk" title="標成已看：這一站收合，側欄打勾">' + '<input type="checkbox" data-vw="' + h(id) + '"' + (vwHas(id) ? ' checked' : '') + '>已看</label>'
    + (vwChanged(id) ? '<span class="chip unverified" title="你標成已看之後，這一站的程式碼又改了">看過後有變更</span>' : '');
}
function vwCount() { var ids = Object.keys(GROUP_OF); return [ids.filter(vwHas).length, ids.length]; }
function vwProgress() { var n = vwCount(); return '<div class="vwp" id="vwp"><span>已看 ' + n[0] + ' / ' + n[1] + ' 站</span><span class="vwt"><i style="width:' + (n[1] ? n[0] / n[1] * 100 : 0) + '%"></i></span></div>'; }
function vwSet(id, on) {
  if (on) VW[id] = vwFp(id); else delete VW[id];
  if (VW_KEEP) lsSet(VW_KEY, JSON.stringify(VW));
  var c = cardOf(id);
  if (c) {
    var ck = c.querySelector('[data-vw]'); if (ck) ck.checked = on;
    var chg = c.querySelector('.prose>h3 .chip.unverified[title^="你標成"]'); if (chg) chg.remove();
    keepAnchor(c, function () { setCardShut(id, on); if (on) delete TOUCH[id]; });
  }
  Array.prototype.forEach.call($toc.querySelectorAll('a.st'), function (a) { if (a.dataset.jump === 's-' + id) a.classList.toggle('vw', on); });
  var p = document.getElementById('vwp'); if (p) p.outerHTML = vwProgress();
  spySoon();
}
document.addEventListener('change', function (e) { var k = e.target.dataset && e.target.dataset.vw; if (k) vwSet(k, e.target.checked); });

// ---- 頁內問答: only when the page is served by `code-mentor serve` (lib/qa.mjs). A file opened directly has no
// server to send to, so no question UI is drawn at all and 看不懂 (copy and paste back) is the only way to ask. ----
// A 問答 button on every station heading and every note opens a floating chat window for that spot. Each spot is one
// conversation (thread): follow-up questions go to the same thread, so the AI reads them with the earlier ones.
var QA = null, QA_SEQ = 0, QA_CUR = null, QA_SEEN = Object.create(null);
var QA_SENDING = new Set(), QA_RETRYING = new Map();
function qaOn() { return !!QA && QA_EN; }
function qaBlocked() { return QA.mode === 'serve' && !!QA.error; }
function qaStation(el) { var c = el.closest('.card'); return c && /^s-/.test(c.id) ? c.id.slice(2) : ''; }
function qaHash(s) { var x = 5381; for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
function qaThread(key) {
  return key.length <= 300 ? key : key.slice(0, 2) + qaHash(key) + ':' + qaHash(key.split('').reverse().join(''));
}
function qaAnswers() { var a = Object.create(null); QA.answers.forEach(function (x) { a[x.id] = x; }); return a; }
function qaOf(thread) { return QA.questions.filter(function (q) { return q.thread === thread; }); }
// the context a 問答 button stands for: a station heading, or one note (its file, lines and text)
function qaCtxOf(btn) {
  var st = qaStation(btn), card = btn.closest('.card'), nb = btn.closest('.nb');
  var stTitle = card ? ((card.querySelector('.prose>h3 .num') || {}).textContent || '') + ' ' + (VW_ST[st] ? VW_ST[st].title || st : '') : '';
  var b = btn.closest('.blk'), path = b ? byId[b.dataset.file].path : '';
  if (!b) return { thread: qaThread('s:' + st), station: st, title: '站 ' + stTitle.trim(), sub: '整站的問題' };
  // the whole file, as this station (or the 依檔案 tab) shows it
  if (!nb) return { thread: qaThread('f:' + st + ':' + path), station: st, path: path, title: path.slice(path.lastIndexOf('/') + 1), sub: (stTitle.trim() ? '站 ' + stTitle.trim() + '　' : '') + '整個檔案的問題' };
  var txt = nb.cloneNode(true); Array.prototype.forEach.call(txt.querySelectorAll('.nk,.xref'), function (x) { x.remove(); });
  var note = txt.textContent.replace(/\s+/g, ' ').trim(), line = +btn.dataset.l || null, to = +btn.dataset.to || null, side = btn.dataset.s;
  var rng = line ? (side === 'old' ? '舊 ' : '') + 'L' + line + (to && to > line ? '–' + to : '') : '';
  return { thread: qaThread('n:' + st + ':' + path + ':' + qaHash(rng + note)), station: st, path: path, side: side, line: line, to: to, note: note.slice(0, 1000),
    title: path.slice(path.lastIndexOf('/') + 1) + (rng ? ' ' + rng : ''), sub: (stTitle.trim() ? '站 ' + stTitle.trim() + '　' : '') + note.slice(0, 60) + (note.length > 60 ? '…' : '') };
}
function qaBtn(kind) { return '<button type="button" class="qbtn" data-qa="' + kind + '" title="在浮動視窗裡問 AI ' + (kind === 'f' ? '這個檔案' : '這一站') + '的問題，回答也顯示在視窗裡"><span class="qi" aria-hidden="true"></span><span class="qw">問答</span><span class="qc"></span></button>'; }
// each 問答 button shows how many questions its spot has, and a dot when an answer came in while the window was closed
function qaBadges() {
  if (!qaOn()) return;
  var ans = qaAnswers();
  Array.prototype.forEach.call(document.querySelectorAll('.qbtn'), function (b) {
    var t = b._t || (b._t = qaCtxOf(b).thread), qs = qaOf(t), c = b.querySelector('.qc');
    var count = qs.length ? String(qs.length) : '';
    if (c.textContent !== count) c.textContent = count;
    b.classList.toggle('has', !!qs.length);
    b.classList.toggle('new', qs.some(function (q) { return ans[q.id] && QA_SEEN[q.id] !== JSON.stringify(ans[q.id]); }) && !(QA_CUR && QA_CUR.thread === t));
  });
}
// An answer is full Markdown (headings, nested lists, tables, fenced code), unlike a note, which keeps the small md().
// Everything goes through h() (in inl and codeHtml) before it becomes HTML.
var QA_LANG = { typescript: 'js', javascript: 'js', csharp: 'cs', 'c#': 'cs', python: 'py', shell: 'ps', powershell: 'ps', pwsh: 'ps', golang: 'go', rust: 'rs', ruby: 'rb', 'c++': 'c' };
var QA_LI = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/, QA_BLOCK = /^\s*(?:```|#{1,6}\s|>|\||[-*+]\s|\d+[.)]\s|(?:-{3,}|\*{3,})\s*$)/;
// a `檔名:行號` cite is drawn small and faint, so it does not break up the sentence it supports
function qaInl(s) { return inl(s).replace(/<code>([^<]*\.\w+:\d+(?:-\d+)?)<\/code>/g, '<code class="cite">$1</code>'); }
function qaList(items) {
  var out = '', open = [];
  items.forEach(function (it) {
    while (open.length && open[open.length - 1].ind > it.ind) out += '</li></' + open.pop().tag + '>';
    if (open.length && open[open.length - 1].ind === it.ind) out += '</li><li>';
    else { // deeper than the open list: a nested one. `start` keeps the number when code or a table split a list
      var tag = it.n == null ? 'ul' : 'ol'; open.push({ ind: it.ind, tag: tag });
      out += '<' + tag + (it.n > 1 ? ' start="' + it.n + '"' : '') + '><li>';
    }
    out += it.text.map(qaInl).join('<br>');
  });
  while (open.length) out += '</li></' + open.pop().tag + '>';
  return out;
}
function qaCells(l) { return l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return qaInl(c.trim()); }); }
function qaMd(t) {
  var L = String(t || '').replace(/\r/g, '').split('\n'), out = [], i = 0, m;
  while (i < L.length) {
    var l = L[i];
    if (!l.trim()) { i++; continue; }
    if ((m = /^\s*```\s*([\w#+-]*)/.exec(l))) {
      var code = [], name = m[1].toLowerCase(), lang = EXT[name] || QA_LANG[name] || (RULES[name] ? name : null);
      for (i++; i < L.length && !/^\s*```\s*$/.test(L[i]); i++) code.push(L[i]);
      i++;
      out.push('<div class="qcode">' + (name ? '<div class="ql">' + h(name) + '</div>' : '') + '<pre><code>' + code.map(function (c) { return codeHtml(c, lang); }).join('\n') + '</code></pre></div>');
    } else if ((m = /^\s*(#{1,6})\s+(.*)$/.exec(l))) {
      var lv = Math.min(m[1].length, 3) + 2; i++;
      out.push('<h' + lv + '>' + qaInl(m[2].replace(/\s+#+\s*$/, '')) + '</h' + lv + '>');
    } else if (/^\s*(?:-{3,}|\*{3,})\s*$/.test(l)) { i++; out.push('<hr>'); }
    else if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-+[\s:|-]*$/.test(L[i + 1] || '')) {
      var head = qaCells(l), rows = [];
      for (i += 2; i < L.length && /^\s*\|/.test(L[i]); i++) rows.push(qaCells(L[i]));
      out.push('<div class="qtbl"><table><thead><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>'
        + rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
    } else if (/^\s*>/.test(l)) {
      var quote = [];
      for (; i < L.length && /^\s*>/.test(L[i]); i++) quote.push(L[i].replace(/^\s*>\s?/, ''));
      out.push('<blockquote>' + qaMd(quote.join('\n')) + '</blockquote>');
    } else if (QA_LI.test(l)) {
      var items = [];
      for (; i < L.length; i++) {
        if ((m = QA_LI.exec(L[i]))) items.push({ ind: m[1].length, n: m[2] == null ? null : +m[2], text: [m[3]] });
        else if (/^\s{2,}\S/.test(L[i]) && !QA_BLOCK.test(L[i])) items[items.length - 1].text.push(L[i].trim()); // an item's own next line
        else if (!L[i].trim() && QA_LI.test(L[i + 1] || '')) continue; // a blank line between two items
        else break;
      }
      out.push(qaList(items));
    } else {
      var para = [l];
      for (i++; i < L.length && L[i].trim() && !QA_BLOCK.test(L[i]); i++) para.push(L[i]);
      out.push('<p>' + para.map(qaInl).join('<br>') + '</p>');
    }
  }
  return '<div class="qmd">' + out.join('') + '</div>';
}
// Two sizes of one window: 完整 (centred, dimmed page behind, for reading a long answer) and 小視窗 (bottom-right,
// the code stays visible). The choice is a shared setting (dg.qafull); the thread, the draft and a running answer stay.
var QA_FULL = lsGet('dg.qafull', '') !== 'off';
var QA_IC = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="';
var QA_IC_MAX = QA_IC + 'M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';
var QA_IC_MIN = QA_IC + 'M13.5 6.5h-4v-4M9.5 6.5 14 2M2.5 9.5h4v4M6.5 9.5 2 14"/></svg>';
function qaSize() {
  var p = qaPanel(), b = p.querySelector('.qsize'), log = p.querySelector('.qlog');
  var room = log.scrollHeight - log.clientHeight, at = room > 0 ? log.scrollTop / room : 1; // same reading spot after the reflow
  p.classList.toggle('full', QA_FULL); p.setAttribute('aria-modal', String(QA_FULL));
  document.getElementById('qmask').hidden = p.hidden || !QA_FULL;
  b.innerHTML = QA_FULL ? QA_IC_MIN : QA_IC_MAX;
  b.title = QA_FULL ? '縮成右下角小視窗' : '放大成完整對話'; b.setAttribute('aria-label', b.title);
  log.scrollTop = at * (log.scrollHeight - log.clientHeight);
}
function qaGrow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 200) + 'px'; }
function qaPanel() {
  var p = document.getElementById('qchat'); if (p) return p;
  document.body.insertAdjacentHTML('beforeend', '<div class="qmask" id="qmask" hidden></div><section class="qchat" id="qchat" role="dialog" aria-label="問答" hidden><header><div class="qt"><b></b><span></span></div><button type="button" class="qsize"></button><button type="button" class="qclose" aria-label="關閉" title="關閉（Esc）">✕</button></header><div class="qlog" aria-live="polite"></div><footer><div class="qbox"><textarea rows="1" aria-label="你的問題" placeholder="問這裡的問題… Enter 送出、Shift+Enter 換行"></textarea><button type="button" class="qsend" title="送出（Enter）">送出</button></div><div class="qhint"></div></footer></section>');
  p = document.getElementById('qchat');
  var ta = p.querySelector('textarea');
  p.querySelector('.qclose').addEventListener('click', qaClose);
  document.getElementById('qmask').addEventListener('click', qaClose);
  p.querySelector('.qsize').addEventListener('click', function () { QA_FULL = !QA_FULL; lsSet('dg.qafull', QA_FULL ? '' : 'off'); qaSize(); ta.focus(); });
  p.querySelector('.qsend').addEventListener('click', qaSend);
  p.querySelector('.qlog').addEventListener('click', function (e) {
    var retry = e.target.closest('.qretry');
    if (retry && !retry.disabled) qaRetry(retry.dataset.id);
  });
  ta.addEventListener('input', function () { qaGrow(ta); });
  ta.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); qaSend(); }
  });
  return p;
}
// Esc closes the window: always in 完整 (it covers the page), in 小視窗 only when the focus is inside it.
// Capture phase, so the side window and the settings panel behind it do not close on the same key.
document.addEventListener('keydown', function (e) {
  var p = document.getElementById('qchat');
  if (e.key !== 'Escape' || e.isComposing || !p || p.hidden || !(QA_FULL || p.contains(e.target))) return;
  e.preventDefault(); e.stopImmediatePropagation(); qaClose();
}, true);
function qaReply(id, a) {
  var progress = QA.progress && QA.progress[id], auto = QA.mode === 'serve', version = JSON.stringify(a);
  var active = typeof progress === 'string' || (a && QA_RETRYING.get(id) === version);
  if (active || !a) {
    var wait = active ? '正在回答…' : auto ? '已排隊，等待背景回答…'
      : QA.listening ? '等待 AI 回答…' : '已排隊：AI 開始聽之後會回答';
    return '<div class="qm ai wait">' + wait + (progress ? '<div>' + h(progress) + '</div>' : '') + '</div>';
  }
  QA_SEEN[id] = version;
  var failed = a.status === 'error', cli = ({ opencode: 'OpenCode', claude: 'Claude Code', codex: 'Codex' })[a.cli] || a.cli;
  var agentName = a.agent || (a.cli === 'opencode' ? 'code-mentor-qa' : '');
  var meta = [cli, agentName, a.ms > 0 ? (a.ms / 1000).toFixed(2) + ' 秒' : ''].filter(Boolean);
  var body = failed ? '<div class="qwarn">回答失敗：' + h(a.answer) + '</div>' : qaMd(a.answer);
  if (a.badCites && a.badCites.length) body += '<div class="qwarn">引用對不上：' + h(a.badCites.join('、')) + '</div>';
  if (meta.length) body += '<small>' + h(meta.join(' · ')) + '</small>';
  if (failed && auto && !qaBlocked()) body += '<button type="button" class="qretry" data-id="' + h(id) + '">重試</button>';
  return '<div class="qm ai">' + body + '</div>';
}
function qaRender() {
  if (!QA_CUR) return qaBadges();
  var p = qaPanel(), log = p.querySelector('.qlog'), ans = qaAnswers(), qs = qaOf(QA_CUR.thread);
  var html = qs.length ? qs.map(function (q) {
    return '<div class="qm me">' + h(q.question).replace(/\n/g, '<br>') + '</div>'
      + qaReply(q.id, ans[q.id]);
  }).join('') : '<p class="qempty">還沒有問題。問完會留在這裡，之後再打開這個「問答」可以接著問。</p>';
  if (log.dataset.h !== html) { var end = log.scrollTop + log.clientHeight >= log.scrollHeight - 8; log.innerHTML = html; log.dataset.h = html; if (end || !log.dataset.once) { log.scrollTop = log.scrollHeight; log.dataset.once = '1'; } }
  var sending = QA_SENDING.has(QA_CUR.thread), send = p.querySelector('.qsend');
  send.disabled = sending || qaBlocked();
  send.textContent = sending ? '送出中' : QA_CUR.sendFailed ? '重送' : '送出';
  p.querySelector('.qhint').textContent = QA.error || QA_CUR.retryError || (QA.mode === 'serve' || QA.listening ? '' : 'AI 沒在聽：問題會先排隊。請在對話裡請 AI「開始聽頁面問題」。');
  qaBadges();
}
function qaOpen(btn) {
  QA_CUR = qaCtxOf(btn);
  var p = qaPanel(), log = p.querySelector('.qlog');
  p.querySelector('.qt b').textContent = QA_CUR.title; p.querySelector('.qt span').textContent = QA_CUR.sub;
  log.dataset.h = ''; log.dataset.once = '';
  p.hidden = false; qaRender(); qaSize();
  var ta = p.querySelector('textarea'); ta.value = ''; qaGrow(ta); ta.focus();
}
function qaClose() {
  var p = document.getElementById('qchat');
  if (p) { p.hidden = true; document.getElementById('qmask').hidden = true; }
  QA_CUR = null; if (QA) qaBadges();
}
async function qaPost(url, body) {
  var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.statusText);
}
async function qaSend() {
  var c = QA_CUR;
  if (!qaOn() || !c || qaBlocked() || QA_SENDING.has(c.thread)) return;
  var ta = qaPanel().querySelector('textarea'), draft = ta.value, question = draft.trim();
  if (!question) return;
  QA_SENDING.add(c.thread); c.sendFailed = false; qaRender();
  try {
    await qaPost('/api/ask', { thread: c.thread, title: c.title, station: c.station, path: c.path, side: c.side, line: c.line, to: c.to, note: c.note, question: question });
    if (QA_CUR === c && ta.value === draft) { ta.value = ''; qaGrow(ta); }
    qaRefresh();
  } catch (_) { c.sendFailed = true; }
  finally { QA_SENDING.delete(c.thread); qaRender(); }
}
async function qaRetry(id) {
  var c = QA_CUR;
  if (!qaOn() || !c || QA.mode !== 'serve' || qaBlocked() || QA_RETRYING.has(id)) return;
  QA_RETRYING.set(id, JSON.stringify(qaAnswers()[id])); c.retryError = ''; qaRender();
  try {
    await qaPost('/api/retry', { id: id });
    await qaRefresh();
  } catch (_) { c.retryError = '重試未送出，請再試一次。'; }
  finally { QA_RETRYING.delete(id); qaRender(); }
}
// 問答 is on by default when served; the status pill is also the on/off switch (dg.qa, shared by every report).
// Off hides every 問答 button and the window; questions already asked stay in qa/ and come back when switched on.
var QA_EN = lsGet('dg.qa', '') !== 'off';
function qaPill() {
  var p = document.getElementById('qap'); if (!p) { document.getElementById('dset').insertAdjacentHTML('afterbegin', '<button type="button" class="qap" id="qap" aria-pressed="true"></button>'); p = document.getElementById('qap'); }
  var auto = QA.mode === 'serve';
  var st = !QA_EN ? 'off' : (auto ? !qaBlocked() : QA.listening) ? 'on' : 'idle';
  p.className = 'qap ' + st; p.setAttribute('aria-pressed', String(QA_EN));
  // short text: the band is as narrow as the sidebar, and folded (set-min) it shows only the dot
  p.innerHTML = '<span class="qd" aria-hidden="true"></span><span class="lbl">' + (st === 'off' ? '問答關' : auto ? (QA.error ? 'AI 不可用' : '背景答題') : st === 'on' ? 'AI 在聽' : 'AI 沒在聽') + '</span>';
  p.title = (st === 'off' ? '問答已關閉。點一下打開。'
    : (QA.error || (auto ? '問答：AI 會在背景回答。' : st === 'on' ? '問答：AI 在聽。' : '問答：AI 沒在聽，問題會先排隊；請在對話裡請 AI 開始聽（code-mentor qa wait）。'))
      + '\n發問：點站標題、檔案標題或說明右上角的「問答」，在浮動視窗裡問。\n點一下關閉問答。');
  p.setAttribute('aria-label', p.title);
  document.documentElement.classList.toggle('qa-on', QA_EN);
}
document.addEventListener('click', function (e) {
  if (!QA || !e.target.closest || !e.target.closest('#qap')) return;
  QA_EN = !QA_EN; lsSet('dg.qa', QA_EN ? '' : 'off');
  if (!QA_EN) qaClose();
  qaPill(); if (QA_EN) qaBadges();
});
function qaRefresh() {
  var seq = ++QA_SEQ;
  return fetch('/api/qa', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (s) {
    if (seq !== QA_SEQ) return;
    QA = s; qaPill(); qaRender();
  }, function () { /* serve stopped: keep what is shown */ });
}
document.addEventListener('click', function (e) {
  var b = QA && QA_EN && e.target.closest && e.target.closest('.qbtn'); if (!b) return;
  e.preventDefault(); e.stopPropagation(); // on a station heading the click must not fold the station
  var p = document.getElementById('qchat');
  if (p && !p.hidden && QA_CUR && QA_CUR.thread === qaCtxOf(b).thread) qaClose(); else qaOpen(b);
}, true);
if (/^https?:$/.test(location.protocol)) {
  // station cards and note rows are drawn per tab and per block: give the new ones their counts
  new MutationObserver(function (changes) {
    if (!qaOn() || qaBadges._t || changes.every(function (m) { return m.target.matches('.qc'); })) return;
    qaBadges._t = setTimeout(function () { qaBadges._t = 0; qaBadges(); }, 50);
  }).observe(document.getElementById('main'), { childList: true, subtree: true });
  window.addEventListener('cm-qa', qaRefresh);
  qaRefresh();
}
function viewFiles() {
  var c = document.createDocumentFragment(), toc = '';
  FWRAPS.length = 0;
  var tools = document.createElement('div'); tools.className = 'tools';
  tools.innerHTML = '排序：<select id="fsort"><option value="kind">依類別</option><option value="path">依路徑</option><option value="size">依大小</option></select>'
    + (FSORT === 'size' ? '' : '　資料夾：<button type="button" data-ff="close" title="每一層資料夾都收合；之後展開某一層時，裡面的子資料夾仍是收合的">全部收合</button><button type="button" data-ff="open" title="每一層資料夾都展開">全部展開</button>');
  c.appendChild(tools);
  var hint = layerHint(); if (hint) c.appendChild(hint);
  var list = files.filter(function (f) { return inLayer(f.path, LAYER); });
  var key = function (f) { return (FSORT === 'kind' ? KINDS.indexOf(kindOf(f.path)) + '\u0000' : '') + dirOf(f.path) + '\u0000' + f.path; };
  var size = function (f) { return MOD ? f.loc || 0 : f.additions + f.deletions; };
  if (FSORT === 'size') list.sort(function (a, b) { return size(b) - size(a); });
  else list.sort(function (a, b) { return key(a) < key(b) ? -1 : 1; }); // sort by dir first so each group stays contiguous
  var max = Math.max.apply(null, [1].concat(files.map(function (f) { return f.additions + f.deletions; })));
  // one file row (main list) + its sidebar link
  function fileRow(f) {
    var refs = refsOf(f), g = (G.files || {})[f.path] || {};
    var wrap = document.createElement('div'); wrap.id = 'file-' + f.id;
    var tot = f.additions + f.deletions, w = Math.max(6, Math.round(90 * tot / max)), aw = tot ? Math.round(100 * f.additions / tot) : 0;
    var flags = (f.generated ? '<span class="flag">產生檔</span>' : '') + (f.large ? '<span class="flag">' + (MOD ? '大檔案' : '大修改') + '</span>' : '') + (!refs.length && !g.skip ? '<span class="flag">未提及</span>' : '') + (g.skip ? '<span class="flag">略過</span>' : '');
    var row = document.createElement('div'); row.className = 'frow';
    row.innerHTML = '<span class="rt" style="--c:' + ROLE_C[roleOf(f)] + '">' + h(roleOf(f)) + '</span><span class="nm">' + (FSORT === 'size' ? h(f.path) : fileName(f)) + '</span>' + (MOD ? '<span class="meta">' + (f.loc || 0) + ' 行</span>' : '<span class="meta">' + h(f.status) + '</span><span class="add">+' + f.additions + '</span><span class="del">−' + f.deletions + '</span><span class="bar" style="width:' + w + 'px"><span style="width:100%"><i class="a" style="width:' + aw + '%"></i><i class="d" style="width:' + (100 - aw) + '%"></i></span></span>') + flags
      + '<span class="refs">' + refs.map(function (u) { return '<a href="#' + (u.mech ? 'logic' : 'scenario') + '" data-jump="' + (u.mech ? 'm-' : 's-') + h(u.s.id) + '">' + h(u.s.title || u.s.id) + '</a>'; }).join('') + '</span>' + (g.summary ? '<span class="meta" style="flex-basis:100%">' + inl(g.summary) + '</span>' : '');
    wrap.appendChild(row);
    var holder = document.createElement('div'); wrap.appendChild(holder);
    row.addEventListener('click', function (e) { if (e.target.tagName === 'A') return; openFile(wrap, f); });
    wrap._open = function () { return openFile(wrap, f, true); };
    wrap._f = f; FWRAPS.push(wrap);
    var tree = FSORT !== 'size';
    return { node: wrap, toc: '<a href="#files/' + h(f.id) + '" data-file="' + h(f.id) + '" title="' + h(f.path) + '"' + (tree ? ' class="fl">' + fileName(f) : '>' + fileLabel(f)) + '</a>' };
  }
  // a folder: caret + folder icon + name + file count; its children sit under it, indented. Clicking the header
  // folds it in both the list and the sidebar (FOLD keeps the state across re-renders)
  function dirNode(n, key, parent) {
    var shut = !!FOLD[key], hd = '<span class="cr" aria-hidden="true">▾</span>' + IC_DIR + '<span class="dt">' + h(n.name).replace(/\//g, '/<wbr>') + '</span><span class="cnt">' + n.count + '</span>';
    var d = document.createElement('div'); d.className = 'tdir' + (shut ? ' shut' : ''); d.dataset.dk = key;
    d.innerHTML = '<div class="dir" role="button" tabindex="0" title="' + h(n.path) + '">' + hd + '</div><div class="tkids"></div>';
    var t = '<div class="tdir' + (shut ? ' shut' : '') + '" data-dk="' + h(key) + '"><div class="gdir" role="button" tabindex="0" title="' + h(n.path) + '">' + hd + '</div><div class="tkids">';
    var kids = d.lastChild;
    Object.keys(n.dirs).sort().forEach(function (k) { t += dirNode(n.dirs[k], key + '/' + k, kids); });
    n.files.forEach(function (f) { var r = fileRow(f); kids.appendChild(r.node); t += r.toc; });
    parent.appendChild(d);
    return t + '</div></div>';
  }
  // folders of `fs` as a tree; a folder holding only one folder and no file merges with it ("src/modules")
  function tree(fs, prefix, parent) {
    var root = { name: '', path: '', dirs: {}, files: [], count: 0 };
    fs.forEach(function (f) {
      var seg = f.path.split('/'), n = root; n.count++;
      for (var i = 0; i < seg.length - 1; i++) {
        n = n.dirs[seg[i]] = n.dirs[seg[i]] || { name: seg[i], path: seg.slice(0, i + 1).join('/'), dirs: {}, files: [], count: 0 };
        n.count++;
      }
      n.files.push(f);
    });
    (function squash(n) {
      Object.keys(n.dirs).forEach(function (k) {
        var c0 = n.dirs[k], ks;
        while (!c0.files.length && (ks = Object.keys(c0.dirs)).length === 1) { var c1 = c0.dirs[ks[0]]; c1.name = c0.name + '/' + c1.name; c0 = c1; }
        delete n.dirs[k]; n.dirs[c0.name] = c0; squash(c0);
      });
    })(root);
    var t = '';
    root.files.forEach(function (f) { var r = fileRow(f); parent.appendChild(r.node); t += r.toc; }); // repo-root files first, no folder
    Object.keys(root.dirs).sort().forEach(function (k) { t += dirNode(root.dirs[k], prefix + k, parent); });
    return t;
  }
  if (FSORT === 'size') {
    toc = '<div class="grp">檔案</div>';
    list.forEach(function (f) { var r = fileRow(f); c.appendChild(r.node); toc += r.toc; });
  } else if (FSORT === 'kind') {
    KINDS.forEach(function (k) {
      var fs = list.filter(function (f) { return kindOf(f.path) === k; }); if (!fs.length) return;
      var kh = document.createElement('h3'); kh.className = 'kind'; kh.textContent = k + '（' + fs.length + '）'; c.appendChild(kh);
      toc += '<div class="grp kind">' + h(k) + '（' + fs.length + '）</div>' + tree(fs, k + ':', c);
    });
  } else toc = tree(list, ':', c);
  return { node: c, toc: toc };
}
// folded folders, by "<kind>:<folder path>"; kept while the page is open
var FOLD = {};
function setFold(key, shut) {
  if (shut) FOLD[key] = 1; else delete FOLD[key];
  Array.prototype.forEach.call(document.querySelectorAll('.tdir'), function (d) { if (d.dataset.dk === key) d.classList.toggle('shut', shut); });
  spySoon();
}
function foldClick(e) {
  var hd = e.target.closest && e.target.closest('.tdir>.dir,.tdir>.gdir'); if (!hd) return;
  if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  var d = hd.parentNode; setFold(d.dataset.dk, !d.classList.contains('shut'));
}
document.addEventListener('click', foldClick);
document.addEventListener('keydown', foldClick);
// 全部收合／展開 the folders of the file tree: every level, not just the top. The state of each folder is stored, so after
// 全部收合 a folder opened by hand shows its sub-folders still folded.
function setAllFolds(shut) {
  var keys = {};
  Array.prototype.forEach.call(document.querySelectorAll('.tdir'), function (d) { keys[d.dataset.dk] = 1; });
  if (shut) Object.keys(keys).forEach(function (k) { FOLD[k] = 1; }); else FOLD = {};
  Array.prototype.forEach.call(document.querySelectorAll('.tdir'), function (d) { d.classList.toggle('shut', !!shut); });
  if (shut) window.scrollTo(0, 0);
  spySoon();
}
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ff]'); if (b) setAllFolds(b.dataset.ff === 'close'); });
// a jump to a file inside folded folders opens them first
function unfoldTo(el) {
  for (var d = el.parentNode; d && d.classList; d = d.parentNode) if (d.classList.contains('tdir') && d.classList.contains('shut')) setFold(d.dataset.dk, false);
}
var FWRAPS = [];
function openFile(wrap, f, keepOpen, lazy) {
  var holder = wrap.lastChild;
  if (holder.firstChild) { if (keepOpen) return holder.firstChild; holder.innerHTML = ''; return null; }
  var b = fileBlock(f, visibleNotes(allNotesOf(f)));
  holder.appendChild(b);
  if (lazy && io) io.observe(b); else fillBlock(b, true);
  return b;
}
// a whole file, open, with its schema and mapping tables under the header
function fileBlock(f, notes) {
  var b = mkBlock(f.id, notes, { forceOpen: true });
  b.dataset.open = '1';
  b.querySelector('.fh').insertAdjacentHTML('afterend', schemaHtml(f) + mappingHtml(f));
  b.querySelector('.fd').textContent = '收合';
  return b;
}

// ---- side window: one file's whole diff with every note (core and detail), without leaving the current view.
// It stays open: another file's button replaces its content. Closed by ✕, Esc, or a tab / layer change (the page re-renders).
var PEEK = null;
function peekFile(fid) {
  var f = byId[fid]; if (!f) return;
  if (!PEEK) {
    PEEK = document.createElement('aside'); PEEK.className = 'dg-peek'; PEEK.setAttribute('aria-label', '側窗：檔案與全部說明');
    PEEK.innerHTML = '<div class="prz" title="拖曳調整側窗寬度，雙擊還原"></div><div class="ph"><span class="nm"></span><button type="button" class="px pw" aria-label="側窗全寬"></button><button type="button" class="px" title="關閉（Esc）" aria-label="關閉側窗">✕</button></div><div class="pc"></div>';
    PEEK.querySelector('.px:not(.pw)').addEventListener('click', closePeek);
    document.body.appendChild(PEEK);
    peekSize();
  }
  if (PEEK.dataset.file === fid && !PEEK.hidden) return;
  PEEK.dataset.file = fid; PEEK.hidden = false;
  var nm = PEEK.querySelector('.nm'); nm.textContent = f.path; nm.title = f.path;
  var b = fileBlock(f, allNotesOf(f));
  // starts in the page's mode; side by side widens the window (.dg-peek.sbs, set in fillBlock). The page-wide buttons leave this block alone.
  BLOCKS.splice(BLOCKS.indexOf(b), 1);
  var pc = PEEK.querySelector('.pc'); pc.innerHTML = ''; pc.appendChild(b); pc.scrollTop = 0;
  fillBlock(b, true);
}
// side window width: drag its left edge (320px to the window width less 120px, dg.peekw; double-click goes back to the
// automatic width) or ⤢ for the whole window (dg.peekfull). Laptops need more than the automatic 48%.
function peekSize() {
  var pw = +lsGet('dg.peekw', 0), full = lsGet('dg.peekfull', '') === '1', btn = PEEK.querySelector('.pw'), rz = PEEK.querySelector('.prz');
  function apply() {
    if (pw) PEEK.style.setProperty('--peek-w', Math.min(pw, window.innerWidth - 120) + 'px'); else PEEK.style.removeProperty('--peek-w');
    PEEK.classList.toggle('full', full);
    btn.textContent = full ? '⤡' : '⤢'; btn.title = full ? '恢復原本寬度' : '側窗全寬';
    window.dispatchEvent(new Event('resize'));
  }
  apply();
  btn.addEventListener('click', function () { full = !full; lsSet('dg.peekfull', full ? '1' : ''); apply(); });
  rz.addEventListener('pointerdown', function (e) {
    e.preventDefault(); rz.setPointerCapture(e.pointerId); rz.classList.add('on');
    function mv(ev) { pw = Math.round(Math.min(window.innerWidth - 120, Math.max(320, window.innerWidth - ev.clientX))); PEEK.style.setProperty('--peek-w', pw + 'px'); }
    function up() { rz.classList.remove('on'); rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); lsSet('dg.peekw', String(pw)); window.dispatchEvent(new Event('resize')); }
    rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up);
  });
  rz.addEventListener('dblclick', function () { pw = 0; lsSet('dg.peekw', ''); apply(); });
}
function togglePeekMax() {
  if (!PEEK || PEEK.hidden || window.innerWidth <= 1100) return false;
  PEEK.querySelector('.pw').click();
}
function closePeek() { if (PEEK) { PEEK.hidden = true; PEEK.querySelector('.pc').innerHTML = ''; PEEK.dataset.file = ''; } }
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePeek(); });

// ---- jump (see / mapping): expand file in files tab, highlight the right side's cell ----
function jumpTo(see) {
  var m = /^(.+):(\d+)$/.exec(see); if (!m) return;
  var r = resolve(m[1]); if (!r) return;
  location.hash = '#files/' + r.file.id + '/' + m[2] + (r.hunk ? '/' + r.hunk.id : '');
}
function doJump(fid, line, hid) {
  var wrap = document.getElementById('file-' + fid);
  if (!wrap) { if (showAll()) wrap = document.getElementById('file-' + fid); if (!wrap) return; }
  unfoldTo(wrap);
  var b = wrap._open(); if (!b) return;
  fillBlock(b, false);
  if (!line) { wrap.scrollIntoView({ block: 'start' }); return; }
  var sel = function (a) { return b.querySelector('td[data-' + a + '="' + line + '"]'); };
  var hk = hid && hunkById[hid] ? hunkById[hid][1] : null, side = 'n';
  if (hk && !hk.lines.some(function (l) { return l.n === +line; })) side = 'o';
  var el = sel(side) || sel(side === 'n' ? 'o' : 'n');
  var tr = b.querySelector('tr[data-' + side + '="' + line + '"]');
  if (!el && !tr) return;
  var target = el || tr; target.classList.add('hit'); if (tr) tr.classList.add('hit');
  target.scrollIntoView({ block: 'center' });
  setTimeout(function () { target.classList.remove('hit'); if (tr) tr.classList.remove('hit'); }, 2500);
}

// ---- router ----
var view = null, cur = null;
var TAB_RE = /^(overview|spine|scenario|files|tables|mech|logic)$/;
// hash -> tab: a tab name that is not shown falls back to the first shown tab; a section id goes to the tab that holds it
function tabOf(k) {
  if (k === 'mech') k = 'logic'; // old links: the mechanisms moved into 邏輯與機制
  if (TABS.indexOf(k) >= 0) return k;
  if (TAB_RE.test(k)) return TABS[0] || 'scenario';
  var by = [[/^ov-/, 'overview'], [/^r-/, 'overview'], [/^p-/, 'spine'], [/^t-/, 'tables'], [/^m-/, 'logic']];
  for (var i = 0; i < by.length; i++) if (by[i][0].test(k) && TABS.indexOf(by[i][1]) >= 0) return by[i][1];
  return 'scenario';
}
function render() {
  var hs = (location.hash || (HAS_OV ? '#overview' : '#scenario')).slice(1).split('/'), tab = tabOf(hs[0]);
  if (cur !== tab) {
    BLOCKS.length = 0; if (lgOff) lgOff(); closePeek();
    var v = tab === 'overview' ? viewOverview() : tab === 'spine' ? viewSpine() : tab === 'files' ? viewFiles() : tab === 'tables' ? viewTables() : tab === 'logic' ? viewLogic() : viewScenario();
    var ct = document.getElementById('content'); ct.innerHTML = ''; ct.appendChild(v.node); linkStations(ct);
    $toc.innerHTML = v.toc; cur = tab; spyOn = null; fitErs();
    Array.prototype.forEach.call(document.querySelectorAll('.tabs a'), function (a) { a.classList.toggle('on', a.dataset.t === tab); });
    var fs = document.getElementById('fsort'); if (fs) { fs.value = FSORT; fs.onchange = function () { FSORT = fs.value; lsSet('dg.fsort', FSORT); cur = null; render(); }; }
  }
  if (tab === 'files' && hs[1]) doJump(hs[1], hs[2], hs[3]);
  else if (!hs[1] && hs[0] && !TAB_RE.test(hs[0])) { var el = document.getElementById(hs[0]); if (/^s-/.test(hs[0])) openGroupOf(hs[0].slice(2)); if (el) land(el); }
  spySoon();
}
// Land a section just below the sticky tab bar. scrollIntoView alone put the heading under the bar, and diagrams
// that resize and blocks that fill in after a tab switch moved it again; so the position is re-checked for ~1.2 s
// and corrected, until the reader scrolls or presses a key.
var landTok = 0;
['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, function () { landTok++; }, { passive: true }); });
function land(el) {
  var tok = ++landTok, n = 0;
  var off = function () { var tb = document.querySelector('.tabbar'); return el.getBoundingClientRect().top - (tb ? tb.getBoundingClientRect().bottom : 0) - 16; };
  var go = function () { var d = off(); if (Math.abs(d) > 2) window.scrollTo(0, Math.max(0, window.scrollY + d)); };
  go();
  (function again() { setTimeout(function () { if (tok !== landTok || !el.isConnected) return; go(); if (++n < 10) again(); }, 120); })();
}
// a station hidden by the current layer: switch to 整體, then scroll
function scrollToId(id) {
  var el = document.getElementById(id);
  if (!el && showAll()) el = document.getElementById(id);
  if (/^s-/.test(id)) openGroupOf(id.slice(2)); // a jump into a folded group opens it first
  if (el) land(el);
}
// switch tab now (not on the later hashchange) and land on the section
function goTo(tab, id) { if (cur !== tab) { location.hash = '#' + tab; render(); } scrollToId(id); }
// Global collapse / expand. Expand confirms first and renders lazily (viewport observer).
function toggleAll(open) {
  var targets = cur === 'files'
    ? FWRAPS.filter(function (w) { return !!w.lastChild.firstChild !== open; })
    : BLOCKS.filter(function (b) { return b.isConnected && (b.dataset.open === '1') !== open; });
  if (open) {
    var seen = {}, nf = 0, big = 0, lines = 0;
    targets.forEach(function (x) {
      var f = x._f || byId[x.dataset.file]; if (seen[f.id]) return; seen[f.id] = 1;
      nf++; if (f.large || f.generated) big++; lines += MOD ? f.loc || 0 : f.additions + f.deletions;
    });
    if (!nf) return;
    if (!window.confirm('要展開 ' + nf + ' 個檔案區塊嗎？其中 ' + big + ' 個是' + (MOD ? '大檔案' : '大修改') + '或產生檔，合計約 ' + lines + (MOD ? ' 行' : ' 行變更') + '。全部展開可能讓頁面變慢。')) return;
  }
  targets.forEach(function (x) {
    if (cur === 'files') { if (open) openFile(x, x._f, false, true); else x.lastChild.innerHTML = ''; }
    else x.setOpen(open, open);
  });
}
document.addEventListener('click', function (e) {
  var t = e.target.closest ? e.target.closest('[data-see],[data-jump],[data-goto],[data-gosp],[data-go],[data-all],[data-peek],[data-raw]') : null; if (!t) return;
  if (t.dataset.raw) { var er = t.parentNode, raw = er.classList.toggle('raw'); t.textContent = raw ? '縮小顯示' : '原始大小'; }
  else if (t.dataset.peek) peekFile(t.dataset.peek);
  else if (t.dataset.gosp) { e.preventDefault(); goTo('spine', t.dataset.gosp); }
  else if (t.dataset.go) { e.preventDefault(); goTo(tabOf(t.dataset.go), t.dataset.go); }
  else if (t.dataset.all) { setPanel(false); toggleAll(t.dataset.all === 'open'); }
  else if (t.dataset.see) { e.preventDefault(); jumpTo(t.dataset.see); }
  else if (t.dataset.goto) { e.preventDefault(); goTo('scenario', t.dataset.goto); }
  else if (t.dataset.jump) {
    var id = t.dataset.jump, want = /^l-/.test(id) ? 'logic' : /^m-/.test(id) ? 'logic' : /^t-/.test(id) ? 'tables' : 'scenario';
    if (t.closest('.dg-toc') || t.closest('.refs')) {
      e.preventDefault();
      var tab = cur === 'files' && t.closest('.refs') ? want : cur;
      goTo(tab, id);
    }
  }
});
// ---- sidebar follows the reading position: the link of the section at the top of the screen lights up ----
function tocTarget(a) { return document.getElementById(a.dataset.jump || (a.dataset.file ? 'file-' + a.dataset.file : '')); }
var spyRaf = 0, spyOn = null;
function spy() {
  spyRaf = 0;
  var tb = document.querySelector('.tabbar'), y = (tb ? tb.offsetHeight : 0) + 24, on = null, best = -Infinity, last = null;
  var atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  Array.prototype.forEach.call($toc.querySelectorAll('a'), function (a) {
    var el = tocTarget(a); if (!el || !el.offsetParent || !a.offsetParent) return; // skip folded folders
    var top = el.getBoundingClientRect().top; last = a;
    if (top <= y && top > best) { best = top; on = a; }
  });
  if (atEnd && last) on = last; // the last section may be too short to reach the top
  if (on === spyOn) return;
  if (spyOn) spyOn.classList.remove('on');
  spyOn = on; if (!on) return;
  on.classList.add('on');
  // reading position moved to another station: open its group, fold the groups left behind (依情境)
  if (cur === 'scenario' && /^s-/.test(on.dataset.jump || '')) autoGroup(on.dataset.jump.slice(2));
  // keep the lit link inside the sidebar's own scroll area, clear of the bottom-left controls
  var r = on.getBoundingClientRect(), t = $toc.getBoundingClientRect();
  if (r.top < t.top + 40 || r.bottom > t.bottom - 140) $toc.scrollTop += r.top - t.top - t.height / 3;
}
function spySoon() { if (!spyRaf) spyRaf = requestAnimationFrame(spy); }
window.addEventListener('scroll', spySoon, { passive: true });
window.addEventListener('resize', spySoon);
$main.innerHTML = head(); syncSeg();
// the layer selector sits bottom-left with the settings button, so it is reachable without scrolling up
document.getElementById('dset').insertAdjacentHTML('afterbegin', layerSelect());
// the bottom-left band: the sidebar list stops above it (--set-h); the chevron folds it to the settings button (dg.setmin)
(function () {
  var set = document.getElementById('dset'), btn = set.querySelector('[data-ui=setmin]'), root = document.documentElement;
  var measure = function () { root.style.setProperty('--set-h', set.offsetHeight + 'px'); };
  var apply = function (min) {
    root.classList.toggle('set-min', min);
    btn.title = min ? '展開檢視與收合按鈕' : '收合成圖示，只留顯示設定'; btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-expanded', min ? 'false' : 'true'); measure();
  };
  apply(lsGet('dg.setmin', '') === '1');
  btn.addEventListener('click', function () { var min = !root.classList.contains('set-min'); lsSet('dg.setmin', min ? '1' : ''); apply(min); });
  if (window.ResizeObserver) new ResizeObserver(measure).observe(set); else window.addEventListener('resize', measure);
})();
window.addEventListener('hashchange', render);
render();
if (io === null) BLOCKS.forEach(function (b) { fillBlock(b); });
