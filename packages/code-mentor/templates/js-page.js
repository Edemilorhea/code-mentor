// [part] js-page.js: shared guide data and helpers, the page header, the display settings panel. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
    s += '<div class="meta">模組 ' + (SRC.paths || []).map(function (p) { return '<code>' + h(p) + '</code>'; }).join('、') + '（版本 ' + (SRC.at ? '<code>' + h(SRC.at) + '</code>' : '工作目錄') + '）</div><div class="meta">分支 <code>' + h(D.branch) + '</code>　' + h(D.date) + (D.uncommitted ? '　含未 commit 變更' : '') + '</div>';
    (SRC.mrs || []).forEach(function (m) { s += '<div class="meta">MR !' + h(m.iid) + ' ' + (m.url ? '<a href="' + h(m.url) + '">' + h(m.title || ('!' + m.iid)) + '</a>' : h(m.title || '')) + (m.author ? '　作者 ' + h(m.author) : '') + '</div>'; });
    if ((D.missing || []).length) s += '<div class="meta">已不存在的檔案：' + D.missing.map(function (p) { return '<code>' + h(p) + '</code>'; }).join('、') + '</div>';
  } else s += '<div class="meta">基準 <code>' + h(D.base) + '</code>（merge-base <code>' + h(D.baseline) + '</code>）→ ' + h(what) + '</div><div class="meta">分支 <code>' + h(D.branch) + '</code>　' + h(D.date) + (D.uncommitted ? '　含未 commit 變更' : '') + '</div>';
  if (mr) s += '<div class="meta">' + (mr.url ? '<a href="' + h(mr.url) + '">' + h(mr.title || ('!' + mr.iid)) + '</a>' : h(mr.title || '')) + (mr.author ? '　作者 ' + h(mr.author) : '') + (mr.target ? '　目標 <code>' + h(mr.target) + '</code>' : '') + '</div>';
  if (mr && mr.description) s += '<details class="commits"><summary>MR 說明</summary>' + md(mr.description) + '</details>';
  if (G.summary) s += '<div class="lead">' + inl(G.summary) + '</div>';
  s += '<div class="keyline"><span><b>' + files.length + '</b> 個檔案</span>' + (MOD ? '<span><b>' + loc + '</b> 行</span>' : '<span class="add">+' + adds + '</span><span class="del">−' + dels + '</span>') + ((D.ignored || []).length ? '<span title="' + h(D.ignored.join('\n')) + '">已排除 ' + D.ignored.length + ' 個 .gitignore 檔案</span>' : '') + '</div>';
  if ((D.commits || []).length) s += '<details class="commits"><summary>' + D.commits.length + ' 個 commit</summary><ul>' + D.commits.map(function (c) { return '<li><code>' + h(c.hash) + '</code> ' + h(c.subject) + '</li>'; }).join('') + '</ul></details>';
  s += '</header>';
  s += '<div class="tabbar"><nav class="tabs">' + TABS_HTML + '</nav><span class="depth-badge" data-depth="' + h(depth) + '" title="' + h(sinfo + '\n深度：' + depth + (dinfo ? '，' + dinfo : '')) + '">' + h(scope + ':' + depth + (G.draft ? '（草稿）' : '')) + '</span></div><div class="content" id="content"></div>';
  return s;
}
// ---- display settings panel (button at the bottom of the sidebar) ----
// content width: 'fill' = whole window, 'wide' = centred up to 1600px, 'read' = centred up to 1240px
var TEXTW = lsGet('dg.textw', ''); if (TEXTW !== 'read' && TEXTW !== 'wide') TEXTW = 'fill';
function applyTextW() { var c = document.documentElement.classList; c.toggle('text-fill', TEXTW === 'fill'); c.toggle('text-wide', TEXTW === 'wide'); }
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
  if (k === 'ui') setUi(d ? UI + d * 0.05 : 1); else if (k === 'noteop') setNoteOp(d ? NOTEOP + d * 0.1 : 1);
  else if (k === 'notew') setNoteW(d ? NOTEW + d * 10 : NOTEW_DEF); else setCodeFs(d ? CODEFS + d : 14);
  t.parentNode.querySelector('.v').textContent = k === 'ui' ? Math.round(UI * 100) + '%' : k === 'noteop' ? Math.round(NOTEOP * 100) + '%' : k === 'notew' ? NOTEW + ' 字' : CODEFS + 'px';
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
    + sz('notew', '每行字數', NOTEW + ' 字', '說明文字一行最多幾個字（中文字），超過就換行，30～200，每次 10。點數字還原 ' + NOTEW_DEF + ' 字。程式碼不受影響')
    + '<div class="ph">文字大小</div>'
    + sz('ui', '介面文字', Math.round(UI * 100) + '%', '標題、說明、側欄、按鈕；不含程式碼')
    + sz('code', '所有程式碼', CODEFS + 'px', '一次調整所有 diff 的字級；工具列的 A− A+ 只調整單一檔案')
    + '<div class="ph">版面</div>'
    + sw('set-tb', VIEW.tb === 'compact', '精簡工具列', '底部浮動工具列只顯示符號，滑鼠停留看說明')
    + '<div class="sz kset" title="全寬：用滿整個視窗；寬：置中，最寬 1600px；置中：最寬 1240px，適合閱讀。記在這個瀏覽器。"><span>內容寬度</span><span class="ctl" role="group" aria-label="內容寬度">' + [['fill', '全寬'], ['wide', '寬'], ['read', '置中']].map(function (w) { return '<button type="button" data-textw="' + w[0] + '" aria-pressed="' + (TEXTW === w[0]) + '">' + w[1] + '</button>'; }).join('') + '</span></div>'
    + sw('set-stfold', STFOLD, '只展開目前的站', '依情境：開啟時只有讀到的那一站（含子站）是展開的，捲到下一站自動展開、前面的自動收合；關閉時全部展開，標題仍可點一下收合')
    + '<div class="ph">快捷鍵</div>'
    + '<div class="sz kset" title="一般版：方向鍵與 PageUp／PageDown；vim 版：h j k l f b。記在這個瀏覽器。"><span>按鍵</span><span class="ctl" role="group" aria-label="快捷鍵版本">'
    + ['std', 'vim'].map(function (k) { return '<button type="button" data-keys="' + k + '" aria-pressed="' + (KEYSET === k) + '">' + (k === 'vim' ? 'vim' : '一般') + '</button>'; }).join('')
    + '</span></div><button type="button" class="klink" data-keyhelp>查看快捷鍵（?）</button>';
}
// key set buttons: only their pressed state changes; rebuilding the panel here would make this same click
// look like a click outside the panel and close it
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('[data-keys],[data-keyhelp],[data-notes],[data-textw]'); if (!t) return;
  if (t.dataset.textw) { TEXTW = t.dataset.textw; lsSet('dg.textw', TEXTW === 'fill' ? '' : TEXTW); applyTextW(); t.parentNode.querySelectorAll('[data-textw]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); }); return; }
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
  else if (t.id === 'set-stfold') { STFOLD = v; lsSet('dg.stfold', v ? '' : 'off'); if (cur === 'scenario') { cur = null; render(); } }
});
