// ---- persisted view state ----
function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage may be blocked */ } }
// tb: floating toolbar labels, 'full' text or 'compact' symbols
var VIEW = { mode: lsGet('dg.mode', 'inline') === 'sbs' ? 'sbs' : 'inline', full: lsGet('dg.full', '') === '1', hideFmt: lsGet('dg.hidefmt', '') === '1', tb: lsGet('dg.tb', '') === 'compact' ? 'compact' : 'full' };
(function () {
  var w = parseFloat(lsGet('dg.w', '')), s = parseFloat(lsGet('dg.split', ''));
  if (w >= 640) document.documentElement.style.setProperty('--diff-width', w + 'px');
  setSplit(s >= 0.2 && s <= 0.8 ? s : 0.5, false);
})();
// ---- sidebar + theme toggles (saved per browser) ----
(function () {
  var root = document.documentElement;
  var sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  // icons: sidebar with an arrow pointing where it will go (close = left, open = right); the theme button shows the theme it switches to
  var svg = function (d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; };
  var PANEL = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>';
  var ICON = {
    close: svg(PANEL + '<path d="M16 9l-3 3 3 3"/>'), open: svg(PANEL + '<path d="M13 9l3 3-3 3"/>'),
    moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>')
  };
  function label(b, icon, text) { b.innerHTML = icon; b.title = text; b.setAttribute('aria-label', text); }
  function apply() {
    var theme = lsGet('dg.theme', sys) === 'light' ? 'light' : 'dark', off = lsGet('dg.toc', '') === 'off';
    root.dataset.theme = theme; root.classList.toggle('toc-off', off);
    var b = document.querySelector('[data-ui=theme]'); if (b) label(b, theme === 'light' ? ICON.moon : ICON.sun, theme === 'light' ? '切換成深色' : '切換成淺色');
    b = document.querySelector('[data-ui=toc]'); if (b) label(b, off ? ICON.open : ICON.close, off ? '顯示側欄' : '收合側欄');
  }
  apply();
  // sidebar width: drag the handle on its right edge (180–480px), double-click to go back to the automatic width
  var tw = +lsGet('dg.tocw', 0); if (tw) root.style.setProperty('--toc-w', tw + 'px');
  var rz = document.createElement('div'); rz.className = 'toc-rz'; rz.title = '拖曳調整側欄寬度，雙擊還原';
  document.body.appendChild(rz);
  rz.addEventListener('pointerdown', function (e) {
    e.preventDefault(); rz.setPointerCapture(e.pointerId); rz.classList.add('on');
    var g = parseFloat(getComputedStyle(root).getPropertyValue('--gutter')) || 0;
    function mv(ev) { tw = Math.round(Math.min(480, Math.max(180, ev.clientX - g))); root.style.setProperty('--toc-w', tw + 'px'); }
    function up() { rz.classList.remove('on'); rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); lsSet('dg.tocw', String(tw)); window.dispatchEvent(new Event('resize')); }
    rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up);
  });
  rz.addEventListener('dblclick', function () { root.style.removeProperty('--toc-w'); lsSet('dg.tocw', ''); window.dispatchEvent(new Event('resize')); });
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-ui]'); if (!t) return;
    var u = t.dataset.ui;
    if (u === 'theme') lsSet('dg.theme', root.dataset.theme === 'light' ? 'dark' : 'light');
    else if (u === 'toc') lsSet('dg.toc', root.classList.contains('toc-off') ? '' : 'off');
    else return;
    apply();
  });
})();
function setSplit(s, save) {
  var st = document.documentElement.style;
  st.setProperty('--split-n', String(s)); st.setProperty('--split', (s * 100) + '%');
  if (save) lsSet('dg.split', String(s));
}

// module mode (diff.source.mode === 'module'): whole files, one column, no +/− and no format-only detection
var MOD = (D.source || {}).mode === 'module';
document.documentElement.classList.toggle('mod', MOD);
var files = D.files, byId = {}, byPath = {}, hunkById = {};
files.forEach(function (f) { byId[f.id] = f; byPath[f.path] = f; f.hunks.forEach(function (x) { hunkById[x.id] = [f, x]; }); });
function resolve(ref) {
  if (hunkById[ref]) return { file: hunkById[ref][0], hunk: hunkById[ref][1] };
  var f = byId[ref] || byPath[ref]; return f ? { file: f } : null;
}
// ---- format-only changes: marked once per page load (markFormat, lib/sbs.mjs), removed from view when VIEW.hideFmt ----
// Only languages where whitespace outside strings has no meaning. FMT_Q: ' and " are the same string quote.
var FMT_Q = /\.(m?[jt]sx?|cjs|mts|cts|css|scss|less)$/i, FMT_N = /\.(cs|java|kt|go|rs|c|h|cc|cpp|hpp|swift|php|jsonc?)$/i;
var FMT_TOTAL = 0;
files.forEach(function (f) {
  f._fmt = 0;
  if (MOD || f.generated || f.binary || !(FMT_Q.test(f.path) || FMT_N.test(f.path))) return;
  f.hunks.forEach(function (x) { f._fmt += markFormat(x.lines, FMT_Q.test(f.path)); });
  FMT_TOTAL += f._fmt;
});
// ---- file role: a coloured tag in front of every file. guide.json files[path].role overrides the path guess.
// Roles listed in FOLD_ROLES start collapsed (settings panel; default: tests and generated files).
var ROLES = [
  ['測試', '#ff5fd2', /(^|\/)(tests?|__tests__|unittests?|integrationtests?|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|tests?\.(cs|java|kt|scala|php)$|fixture\.cs$|_(test|spec)\.(go|py|rb|exs)$|(^|\/)test_[^/]*\.py$|_(test|tests|unittest)\.(rs|c|cc|cpp|cxx)$|(^|\/)benches\//i],
  ['產生檔', '#9aa4b2', /(^|\/)migrations\/|(^|\/)db\/migrate\/|(^|\/)alembic\/versions\/|(^|\/)db\/schema\.rb$|\.designer\.cs$|modelsnapshot\.cs$|(^|\/)efc?pt[\w.-]*\.json$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.sum|cargo\.lock|gemfile\.lock|composer\.lock|poetry\.lock|pipfile\.lock|uv\.lock)$|\.min\.(js|css)$|\.pb\.(go|cc|h)$|_pb2\.py$|\.g\.dart$|(^|\/)src\/schema\.rs$/i],
  ['前端頁面', '#818cf8', /^(?!.*(^|\/)components\/)(.*\/)?(pages|views|layouts)\/.*\.(tsx|jsx|vue|svelte|astro|cshtml|erb|jsp|twig)$|(^|\/)app\.vue$|\.blade\.php$|(^|\/)\+?page\.(tsx|jsx|svelte)$/i],
  ['前端元件', '#22d3ee', /\.(tsx|jsx|vue|svelte|astro|razor)$|\.component\.(ts|html)$/i],
  ['前端 Model', '#a3e635', /\.(models?|schema|types?|dto)\.[cm]?[jt]s$|\.d\.ts$/i],
  ['前端 Service', '#facc15', /\.(service|api)\.[cm]?[jt]s$|(^|\/)utils\/api\.[jt]s$|(^|\/)use[A-Z]\w*\.[jt]s$|(^|\/)(composables|stores?)\/[^/]*\.[jt]s$/],
  ['API 入口', '#fb923c', /controller\.(cs|java|kt|scala|php|rb|py|go|[cm]?[jt]s)$|(^|\/)controllers?\/|(^|\/)server\/(api|routes)\/|(^|\/)(views|urls|routers?)\.py$|(^|\/)(routes?|routers?)\/[^/]*\.(py|go|rb|php|rs)$|(^|\/)routes\.rb$/i],
  ['跨模組契約', '#2dd4bf', /(^|\/)integrationevent\/|\.(proto|graphqls|avsc)$/i],
  ['規則', '#f87171', /(rules?|policy|validator)\.(cs|java|kt|scala|php|rb|py|go)$|(^|\/)polic(y|ies)\/|(^|\/)domain\/models\//i],
  ['Handler', '#e879f9', /handlers?\.(cs|java|kt|scala|go|py|rs|cpp|cc)$|(^|\/)handlers?\/[^/]*\.rs$/i],
  ['後端 Command／Query', '#c084fc', /(command|query)\.(cs|java|kt|scala)$|(^|\/)(commands|queries)\//i],
  ['API DTO', '#4ade80', /(^|\/)application\/models\/|(request|response|result|view|dto)\.cs$|(request|response|dto)\.(java|kt|scala|php|go)$|(^|\/)(serializers|schemas)\.py$|(^|\/)http\/requests\//i],
  ['Entity', '#d4a373', /(^|\/)domain\/(entities|enums)\/|entity\.(java|kt|scala)$|(^|\/)(entity|entities)\/[^/]*\.(java|kt|scala)$|(^|\/)models?\/[^/]*\.(py|go|rb|php|rs)$|(^|\/)models?\.rs$|(^|\/)models\.py$|_model\.(go|py)$/i],
  ['後端 Service', '#f472b6', /(service|repository|repo|dao)\.(cs|java|kt|scala|php|py|go|rb|rs|cpp|cc|h|hpp)$/i],
  ['DB 設定', '#38bdf8', /(^|\/)configurations\/|context\.cs$|(^|\/)(config\/)?database\.(php|yml|yaml)$|(^|\/)(alembic\.ini|persistence\.xml|knexfile\.[jt]s|drizzle\.config\.[jt]s|ormconfig\.(json|[jt]s))$/i],
  ['設定／資料', '#fbbf24', /\.(json|ya?ml|toml|ini|properties|csproj|gradle|config|docx|xlsx|env\.example)$|\.gradle\.kts$|\.cmake$|(^|\/)(pom\.xml|go\.mod|cargo\.toml|build\.rs|cmakelists\.txt|meson\.build|conanfile\.(txt|py)|vcpkg\.json|gemfile|pipfile|requirements[^/]*\.txt|dockerfile|makefile)$/i],
  ['其他', '#94a3b8', /$/]
];
var ROLE_C = {}; ROLES.forEach(function (r) { ROLE_C[r[0]] = r[1]; });
var RCACHE = {};
function roleOf(f) {
  if (RCACHE[f.path]) return RCACHE[f.path];
  // '後端 Model' is the old name, split into API DTO／Entity; old reports show it as API DTO
  var o = ((typeof G !== 'undefined' && G.files) || {})[f.path], ro = o && (o.role === '後端 Model' ? 'API DTO' : o.role), k = ro && ROLE_C[ro] ? ro : null;
  if (!k) k = f.generated ? '產生檔' : ROLES.filter(function (r) { return r[2].test(f.path); })[0][0];
  return (RCACHE[f.path] = k);
}
function roleTag(f) { var k = roleOf(f); return '<button type="button" class="rt" data-role="' + h(k) + '" style="--c:' + ROLE_C[k] + '" title="' + h(k) + '：點一下收合或展開所有同類檔案">' + h(k) + '</button>'; }
var FOLD_ROLES = (function () { var v = lsGet('dg.foldroles', null); return v == null ? { '測試': 1, '產生檔': 1 } : v.split('|').reduce(function (a, k) { if (k) a[k] = 1; return a; }, {}); })();
function setFoldRole(k, on) { if (on) FOLD_ROLES[k] = 1; else delete FOLD_ROLES[k]; lsSet('dg.foldroles', Object.keys(FOLD_ROLES).join('|')); }
// tag click: every block of that role follows this one (open ones close, else all open)
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('.blk .rt'); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  var b0 = t.closest('.blk'), open = b0.dataset.open !== '1';
  setRoleOpen(t.dataset.role, open);
  if (!open) b0.keepTop(function () {});
}, true);
// open or close every block of one role now (tag click, 預設收合 switch)
function setRoleOpen(k, open) {
  BLOCKS.forEach(function (b) { if (b.isConnected && roleOf(byId[b.dataset.file]) === k && (b.dataset.open === '1') !== open) b.setOpen(open, open); });
}
var KL = { why: '為什麼', good: '好處', risk: '風險', bug: '問題', info: '說明', what: MOD ? '做什麼' : '改了什麼', how: MOD ? '怎麼做' : '怎麼改', syntax: '語法／用法' };

// ---- notes ----
function seeLabel(see) {
  var p = String(see).split(':'), r = resolve(p[0]);
  return (r ? r.file.path.slice(r.file.path.lastIndexOf('/') + 1) : p[0]) + ' L' + (p[1] || '');
}
// 只看哪種說明 (NKIND): a hidden note leaves a badge (怎／為／語…) in the line-number gutter of the code line it sits on.
// The badge shows only while its kind is hidden (CSS); a click opens or closes those notes. 問題／風險 are never hidden.
var NID = 0;
function noteBadges(list) {
  var by = {};
  list.forEach(function (n) {
    var k = KL[n.kind] ? n.kind : 'info'; if (k === 'risk' || k === 'bug') return;
    if (!n._nid) n._nid = ++NID;
    (by[k] = by[k] || []).push(n);
  });
  return Object.keys(by).map(function (k) {
    var ns = by[k], tip = KL[k] + (ns.length > 1 ? ' ×' + ns.length : '') + '：' + String(ns[0].text || '').replace(/[`*\n]/g, ' ').slice(0, 60) + '…\n點一下打開／收起';
    return '<button type="button" class="nbd k-' + k + '" data-nids="' + ns.map(function (n) { return n._nid; }).join(',') + '" title="' + h(tip) + '" aria-label="' + h(KL[k]) + '：打開這則說明">' + h(KL[k].charAt(0)) + '</button>';
  }).join('');
}
function noteBlock(n) {
  if (!n._nid) n._nid = ++NID;
  var range = typeof n.to === 'number' && n.to > n.line ? '<b>' + (n.side === 'old' ? '舊 ' : '') + 'L' + n.line + '–L' + n.to + '</b> ' : '';
  var k = KL[n.kind] ? n.kind : 'info';
  var rl = 'L' + n.line + (typeof n.to === 'number' && n.to > n.line ? '–' + n.to : '') + (n.side === 'old' ? '（舊）' : '');
  return '<div class="nb nk-' + k + (n.tier === 'detail' ? ' tier-d' : '') + '" data-nid="' + n._nid + '"><div class="nk">' + (n.step ? '<span class="badge">' + h(n.step) + '</span>' : '') + range + h(KL[k]) + (n.tier === 'detail' ? '<span class="td">細部</span>' : '')
    + '<button type="button" class="nq" data-q="' + h(rl) + '" title="複製一段文字，貼回對話，請 AI 重寫這則說明">看不懂</button>'
    // 問答: only shown when the page is served by `code-mentor serve` (html.qa-on, see 頁內問答 in js-app.js)
    + '<button type="button" class="qbtn" data-qa="n" data-l="' + (typeof n.line === 'number' ? n.line : '') + '" data-to="' + (typeof n.to === 'number' ? n.to : '') + '" data-s="' + (n.side === 'old' ? 'old' : 'new') + '" title="在浮動視窗裡問 AI 這則說明的問題，回答也顯示在視窗裡"><span class="qi" aria-hidden="true"></span>問答<span class="qc"></span></button></div>' + md(n.text)
    + (n.see ? '<a class="xref" href="javascript:void 0" data-see="' + h(n.see) + '">→ ' + h(seeLabel(n.see)) + '</a>' : '') + '</div>';
}
function noteRowInline(list) {
  return list.length ? '<tr class="nrow"><td colspan="4" class="nt">' + list.map(noteBlock).join('') + '</td></tr>' : '';
}
function noteRowSbs(L, R) {
  if (!L.length && !R.length) return '';
  return '<tr class="nrow"><td colspan="2" class="nt' + (L.length ? '' : ' f') + '">' + L.map(noteBlock).join('') + '</td><td colspan="2" class="nt' + (R.length ? '' : ' f') + '">' + R.map(noteBlock).join('') + '</td></tr>';
}

// ---- rows ----
function cellCode(l, lang, mask, wcls) { return codeHtml(l.s, lang, mask, wcls); }
function wrapCls(l) { return l && l.s.length > 400 ? ' wrap' : ''; }
function pairMasks(r) {
  if (!r.pair) return null;
  if (r.pair._m === undefined) r.pair._m = wordDiff(r.pair[0].s, r.pair[1].s);
  return r.pair._m;
}
function rowInline(r, lang, bg) {
  var x = r.l || r.r, m = pairMasks(r), cls = x.t === '+' ? 'a' : x.t === '-' ? 'd' : '';
  var mask = m ? (x.t === '-' ? m[0] : m[1]) : null, tint = (r.inL || r.inR) ? ' rg' : '';
  return '<tr class="' + cls + '" data-o="' + (x.o == null ? '' : x.o) + '" data-n="' + (x.n == null ? '' : x.n) + '"><td class="no">' + (bg ? '<span class="nbg">' + bg + '</span>' : '') + (x.o == null ? '' : x.o) + '</td><td class="no">' + (x.n == null ? '' : x.n)
    + '</td><td class="sg">' + (x.t === ' ' ? '' : x.t) + '</td><td class="code' + tint + wrapCls(x) + '"><span class="sx">' + cellCode(x, lang, mask, x.t === '-' ? 'wd' : 'wa') + '</span></td></tr>';
}
function rowSbs(r, lang, bg) {
  var m = pairMasks(r), out = '<tr>', g = bg ? '<span class="nbg">' + bg + '</span>' : '';
  if (r.l) {
    var lc = r.l.t === '-' ? 'd' : '';
    out += '<td class="no ' + lc + '">' + g + r.l.o + '</td><td class="m ' + lc + (r.inL ? ' rg' : '') + wrapCls(r.l) + '" data-o="' + r.l.o + '"><span class="sx">' + cellCode(r.l, lang, m && r.l.t === '-' ? m[0] : null, 'wd') + '</span></td>';
  } else out += '<td class="no e">' + g + '</td><td class="m e"></td>';
  if (r.r) {
    var rc = r.r.t === '+' ? 'a' : '';
    out += '<td class="no ' + rc + '">' + r.r.n + '</td><td class="m ' + rc + (r.inR ? ' rg' : '') + wrapCls(r.r) + '" data-n="' + r.r.n + '"><span class="sx">' + cellCode(r.r, lang, m && r.r.t === '+' ? m[1] : null, 'wa') + '</span></td>';
  } else out += '<td class="no e"></td><td class="m e"></td>';
  return out + '</tr>';
}
function hunkNoteFilter(ns, f, hk) { return ns.filter(function (n) { return n.hunk === hk.id || n.hunk === f.id || n.hunk === f.path; }); }
// ---- focus view: keep only rows near annotated lines, fold the rest ----
var CTX = 3;
function hasLineNotes(ns) { return ns.some(function (n) { return typeof n.line === 'number'; }); }
function coreRanges(ns) {
  var s = { o: [], n: [] };
  ns.forEach(function (n) {
    if (typeof n.line !== 'number') return;
    var end = typeof n.to === 'number' && n.to > n.line ? n.to : n.line;
    (n.side === 'old' ? s.o : s.n).push([n.line - CTX, end + CTX]);
  });
  return s;
}
function inRanges(v, rs) { if (v == null) return false; for (var i = 0; i < rs.length; i++) if (v >= rs[i][0] && v <= rs[i][1]) return true; return false; }
function rowKept(r, cr) {
  if (r.above.L.length || r.above.R.length || r.below.L.length || r.below.R.length) return true;
  return inRanges(r.l && r.l.o, cr.o) || inRanges(r.r && r.r.n, cr.n);
}
function hasNote(r) { return !!(r.above.L.length || r.above.R.length || r.below.L.length || r.below.R.length); }
// a format-only row can be hidden unless a note sits on it or covers it
function fmtRow(r) { return r.fmt && !r.inL && !r.inR && !hasNote(r); }
// b: block (for unfolded state); focus: fold rows outside annotated ranges;
// hideFmt: remove format-only rows, and the whole hunk (header included) when nothing else is left to read
function hunkHtml(f, hk, ns, mode, lang, b, focus, hideFmt) {
  var scope = b._scope, shownHunks = scope && !fullOf(b) ? f.hunks.filter(function (x) { return scope.indexOf(x.id) >= 0; }) : f.hunks;
  var index = shownHunks.indexOf(hk) + 1, total = shownHunks.length, count = counts(hk);
  var oldRange = 'L' + hk.oldStart + (count.o ? '–L' + (hk.oldStart + count.o - 1) : '（0 行）');
  var newRange = 'L' + hk.newStart + (count.n ? '–L' + (hk.newStart + count.n - 1) : '（0 行）');
  var label = '<span class="hi">區塊 ' + index + '/' + total + (MOD ? ' · ' + newRange : ' · 舊 ' + oldRange + ' · 新 ' + newRange) + '</span>';
  if (scope && scope.indexOf(hk.id) < 0) label += '<span class="outside">本站範圍外</span>';
  var rows = pairRows(hk, ns, mode);
  if (hideFmt) {
    rows = rows.filter(function (r) { return !fmtRow(r); });
    if (!rows.some(function (r) { return r.l !== r.r || hasNote(r); })) return '';
  }
  var closed = !!b._hunkClosed[hk.id];
  var o = ['<tr class="h"><td colspan="4"><button type="button" class="hunk-toggle" data-hunk-toggle="' + h(hk.id) + '" aria-expanded="' + (!closed) + '" title="收合／展開區塊（快捷鍵 x）" aria-label="區塊 ' + index + '/' + total + '：收合或展開（快捷鍵 x）"><span class="hunk-caret" aria-hidden="true">' + (closed ? '▸' : '▾') + '</span>' + label + '<span class="hh">' + h(hk.header) + '</span></button></td></tr>'];
  // a folded hunk says what it hides, so the unchanged lines after it are not read as its content
  if (closed) return o.concat('<tr class="gap"><td colspan="4"><button type="button" data-hunk-open="' + h(hk.id) + '">⋯ 已收合這個區塊（' + (MOD ? '' : '舊 ' + oldRange + ' · ') + '新 ' + newRange + '），點開</button></td></tr>').join('');
  var cr = focus && rows.some(hasNote) ? coreRanges(ns) : null, keep = null, i = 0;
  if (focus && !cr) {
    keep = {};
    rows.forEach(function (r, k) {
      if ((r.l && r.l.t !== ' ') || (r.r && r.r.t !== ' ') || hasNote(r))
        for (var j = Math.max(0, k - CTX); j <= Math.min(rows.length - 1, k + CTX); j++) keep[j] = true;
    });
  }
  function shown(k) { return !focus || (cr ? rowKept(rows[k], cr) : keep[k]); }
  function emit(r) {
    o.push(mode === 'sbs' ? noteRowSbs(r.above.L, r.above.R) : noteRowInline(r.above.L.concat(r.above.R)));
    var bg = hasNote(r) ? noteBadges(r.above.L.concat(r.above.R, r.below.L, r.below.R)) : '';
    o.push(mode === 'sbs' ? rowSbs(r, lang, bg) : rowInline(r, lang, bg));
    o.push(mode === 'sbs' ? noteRowSbs(r.below.L, r.below.R) : noteRowInline(r.below.L.concat(r.below.R)));
  }
  while (i < rows.length) {
    if (shown(i)) { emit(rows[i++]); continue; }
    var j = i; while (j < rows.length && !shown(j)) j++;
    var key = hk.id + ':' + i;
    if (b._unfold[key]) { o.push('<tr class="gap"><td colspan="4"><button type="button" class="un" data-refold="' + h(key) + '">⋮ 收合這 ' + (j - i) + ' 行</button></td></tr>'); rows.slice(i, j).forEach(emit); }
    else o.push('<tr class="gap"><td colspan="4"><button type="button" data-fold="' + h(key) + '">⋯ 略過 ' + (j - i) + ' 行，點開</button></td></tr>');
    i = j;
  }
  return o.join('');
}

// ---- expandable context (needs file.content = full new file) ----
var STEP = 20;
function counts(hk) {
  var no = 0, nn = 0; hk.lines.forEach(function (l) { if (l.t !== '+') no++; if (l.t !== '-') nn++; });
  return { o: no, n: nn };
}
function effStart(hk) { var c = counts(hk); return { o: c.o ? hk.oldStart : hk.oldStart + 1, n: c.n ? hk.newStart : hk.newStart + 1 }; }
function effEnd(hk) { var c = counts(hk); return { o: c.o ? hk.oldStart + c.o - 1 : hk.oldStart, n: c.n ? hk.newStart + c.n - 1 : hk.newStart }; }
function gapInfo(f, hs, i) {
  if (!f.content || f.status === 'added' || !hs.length) return null;
  var start, end, off;
  if (i === 0) { start = 1; var s0 = effStart(hs[0]); end = s0.n - 1; off = s0.n - s0.o; }
  else if (i === hs.length) { var e = effEnd(hs[i - 1]); start = e.n + 1; end = f.content.length; off = e.n - e.o; }
  else { var a = effEnd(hs[i - 1]), b = effStart(hs[i]); start = a.n + 1; end = b.n - 1; off = b.n - b.o; }
  if (end < start) return null;
  return { start: start, end: end, off: off, hasPrev: i > 0, hasNext: i < hs.length };
}
function ctxLine(g, n, f) { return { t: ' ', o: n - g.off, n: n, s: f.content[n - 1] == null ? '' : f.content[n - 1] }; }
function ctxRows(g, from, to, f, mode, lang) {
  var o = [];
  for (var n = from; n <= to; n++) { var x = ctxLine(g, n, f), r = { l: x, r: x, pair: null, inL: false, inR: false }; o.push(mode === 'sbs' ? rowSbs(r, lang) : rowInline(r, lang)); }
  return o.join('');
}
function gapHtml(b, f, g, i, mode, lang) {
  var st = (b._gaps[i] = b._gaps[i] || { t: 0, b: 0 }), total = g.end - g.start + 1, hidden = total - st.t - st.b, o = [];
  if (st.t) o.push(ctxRows(g, g.start, g.start + st.t - 1, f, mode, lang));
  if (hidden > 0 || st.t || st.b) {
    var btn = '', bt = function (act, txt, cls) { return '<button type="button"' + (cls ? ' class="' + cls + '"' : '') + ' data-gap="' + i + '" data-act="' + act + '">' + txt + '</button>'; };
    if (hidden > 0) {
      if (g.hasPrev) btn += bt('down', '↓ 展開 ' + Math.min(STEP, hidden) + ' 行');
      if (g.hasNext) btn += bt('up', '↑ 展開 ' + Math.min(STEP, hidden) + ' 行');
      btn += bt('all', '展開全部 ' + hidden + ' 行');
    }
    if (st.t > 0) btn += bt('undown', '↑ 收合 ' + Math.min(STEP, st.t) + ' 行', 'un');
    if (st.b > 0) btn += bt('unup', '↓ 收合 ' + Math.min(STEP, st.b) + ' 行', 'un');
    if (st.t + st.b > 0) btn += bt('none', '收合全部 ' + (st.t + st.b) + ' 行', 'un');
    o.push('<tr class="gap"><td colspan="4">' + btn + '</td></tr>');
  }
  if (st.b) o.push(ctxRows(g, g.end - st.b + 1, g.end, f, mode, lang));
  return o.join('');
}
function gapClick(b, btn) {
  var i = +btn.dataset.gap, f = byId[b.dataset.file], hs = f.hunks, g = gapInfo(f, hs, i);
  if (!g) return;
  var st = b._gaps[i] = b._gaps[i] || { t: 0, b: 0 }, hidden = Math.max(0, g.end - g.start + 1 - st.t - st.b), act = btn.dataset.act;
  if (act === 'all') st.t += hidden;
  else if (act === 'down') st.t += Math.min(STEP, hidden);
  else if (act === 'up') st.b += Math.min(STEP, hidden);
  else if (act === 'undown') st.t = Math.max(0, st.t - STEP);
  else if (act === 'unup') st.b = Math.max(0, st.b - STEP);
  else if (act === 'none') { st.t = 0; st.b = 0; }
  else return;
  fillBlock(b, true);
}

// ---- block ----
function modeOf(b) { return MOD ? 'inline' : b._ov || VIEW.mode; }
// long lines: side-by-side wraps by default (like GitLab), single column scrolls; the toolbar overrides per block
function wrapOf(b) { return b._wrap != null ? b._wrap : modeOf(b) === 'sbs'; }
function fullOf(b) { return b._fv != null ? b._fv : VIEW.full; }
function fvLabel(b) {
  var f = byId[b.dataset.file];
  return fullOf(b) ? '只看重點' : '看完整檔案' + (f.content || f.status === 'added' ? '' : '（僅 diff）');
}
function fillBlock(b, force) {
  var mode = modeOf(b), full = fullOf(b), key = mode + (full ? ':full' : '') + (VIEW.hideFmt ? ':nofmt' : '') + ':' + (typeof LAYER === 'string' ? LAYER : '');
  if (!force && b.dataset.done === '1' && b.dataset.rmode === key) return;
  var f = byId[b.dataset.file], hk = b.dataset.hunk && !full ? hunkById[b.dataset.hunk][1] : null;
  var hs = full ? f.hunks : b._scope ? f.hunks.filter(function (x) { return b._scope.indexOf(x.id) >= 0; }) : hk ? [hk] : f.hunks;
  var lang = langOf(f.path), ns = b._notes || [], body = '';
  // a station's notes may target other files: only this file's own line notes switch on focus mode
  var focus = !full && (!!b._scope || hasLineNotes(ns.filter(function (n) { var hb = hunkById[n.hunk]; return n.hunk === f.id || n.hunk === f.path || (hb && hb[0] === f); })));
  if (!hs.length) body = '<tr class="h"><td colspan="4">' + (f.binary ? '二進位檔' : '沒有內容變更（僅改名或權限）') + '</td></tr>';
  else {
    // full: whole file (all hunks + every gap line); focus: annotated rows only, no gap bars
    var whole = full || (!hk && !b._scope && !focus);
    var gap = function (i) {
      var g = gapInfo(f, hs, i); if (!g) return '';
      return full ? ctxRows(g, g.start, g.end, f, mode, lang) : gapHtml(b, f, g, i, mode, lang);
    };
    hs.forEach(function (x, i) {
      if (whole) body += gap(i);
      // the whole-file view shows every line of the file, so it never hides format-only rows
      body += hunkHtml(f, x, hunkNoteFilter(ns, f, x), mode, lang, b, focus, !full && !MOD && VIEW.hideFmt);
    });
    if (whole) body += gap(hs.length);
  }
  // module mode: old and new line numbers are the same, so one number column (the old one is hidden in report.css)
  var cg = mode === 'sbs' ? '<colgroup><col style="width:52px"><col class="cm"><col style="width:52px"><col></colgroup>' : '<colgroup>' + (MOD ? '<col style="width:0">' : '<col style="width:52px">') + '<col style="width:52px"><col style="width:20px"><col></colgroup>';
  var bd = b.querySelector('.bd');
  bd.innerHTML = (full && b._scope ? '<div class="scope-hint">完整檔案；標為「本站範圍外」的區塊與區塊間的內容不屬於本站引用。</div>' : '')
    + '<table class="df ' + mode + '">' + cg + body + '</table>' + (mode === 'sbs' ? '<div class="sph" title="拖曳調整左右欄寬，雙擊還原"></div>' : '')
    + '<div class="sxb ' + mode + '"><div class="sxl"><i></i></div>' + (mode === 'sbs' ? '<div class="sxr"><i></i></div>' : '') + '</div>';
  b.dataset.done = '1'; b.dataset.rmode = key; b.classList.toggle('wrapall', wrapOf(b));
  var selected = bd.querySelectorAll('button[data-hunk-toggle]'), found = false;
  for (var si = 0; si < selected.length; si++) if (selected[si].dataset.hunkToggle === b._selectedHunk) { selected[si].closest('tr').classList.add('selected'); found = true; break; }
  if (!found) b._selectedHunk = null;
  nkRows(bd);
  var pk = b.closest('.dg-peek'); if (pk) pk.classList.toggle('sbs', mode === 'sbs'); // the side window widens for side by side
  b.style.removeProperty('--sxl'); b.style.removeProperty('--sxr');
  sxWatch(b, bd.querySelector('table.df'));
  var tg = b.querySelector('.tg');
  tg.textContent = '顯示：' + (mode === 'sbs' ? '並排' : '單欄');
  b.querySelector('.fv').textContent = fvLabel(b);
}
// ---- no-wrap long lines: code cells clip; each code column (one in single column, left + right side by side) gets its own
// scrollbar, stuck above the screen bottom, that shifts that column's text sideways (--sxl / --sxr on the block) ----
var SX = [['.sxl', 'td.code,td.m[data-o]', '--sxl'], ['.sxr', 'td.m[data-n]', '--sxr']];
function sxFit(b) {
  var bd = b.querySelector('.bd'), bar = bd && bd.querySelector('.sxb'); if (!bar) return;
  if (b.dataset.open !== '1' || b.classList.contains('wrapall')) { bar.style.display = 'none'; return; }
  bar.style.display = '';
  var br = bd.getBoundingClientRect(), any = false;
  SX.forEach(function (s) {
    var sc = bar.querySelector(s[0]); if (!sc) return;
    var cells = bd.querySelectorAll(s[1]), w = 0, ref = null;
    for (var i = 0; i < cells.length; i++) {
      if (cells[i].classList.contains('wrap')) continue; // >400-char lines always wrap
      ref = ref || cells[i];
      var x = cells[i].firstChild; if (x && x.offsetWidth > w) w = x.offsetWidth;
    }
    var over = !!ref && w + 16 > ref.clientWidth + 1;
    sc.style.display = over ? '' : 'none'; any = any || over;
    if (over) { var r = ref.getBoundingClientRect(); sc.style.left = (r.left - br.left) + 'px'; sc.style.width = r.width + 'px'; sc.firstChild.style.width = (w + 16) + 'px'; }
    b.style.setProperty(s[2], over ? -sc.scrollLeft + 'px' : '0px');
  });
  if (!any) bar.style.display = 'none';
}
// re-fit when the column widths change (window, diff width, split drag) or the text size changes
function sxWatch(b, tbl) {
  if (!('ResizeObserver' in window)) { sxFit(b); return; }
  b._sxo = b._sxo || new ResizeObserver(function () { sxFit(b); });
  b._sxo.disconnect(); b._sxo.observe(tbl);
  SX.forEach(function (s) { var c = tbl.querySelector(s[1]); if (c) b._sxo.observe(c); });
}
var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
  es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); if (e.target.dataset.open === '1') fillBlock(e.target); } });
}, { rootMargin: '600px' }) : null;
var BLOCKS = [];
// per-file code font size (px) set from the toolbar; survives re-render/route changes, not page reload
var FS = {};
// page-wide sizes from the settings panel: CODEFS = default code px (a file's own size overrides it), UI = interface text scale
var CODEFS = Math.min(24, Math.max(10, parseInt(lsGet('dg.codefs', ''), 10) || 14));
var UI = Math.min(1.4, Math.max(0.9, parseFloat(lsGet('dg.ui', '')) || 1));
function applySizes() { var st = document.documentElement.style; st.setProperty('--fs-code', CODEFS + 'px'); st.setProperty('--ui', String(UI)); }
applySizes();
function fsOf(b) { return FS[b.dataset.file] || CODEFS; }
// all code at once: drops every per-file size so the new default applies everywhere
function setCodeFs(v) {
  CODEFS = Math.min(24, Math.max(10, v)); lsSet('dg.codefs', CODEFS === 14 ? '' : String(CODEFS));
  Object.keys(FS).forEach(function (k) { delete FS[k]; });
  BLOCKS.forEach(function (b) { b.style.removeProperty('--fs-code'); });
  applySizes(); window.dispatchEvent(new Event('resize'));
}
// Note rows between the code lines (td.nt): one page-wide display mode and an opacity, both kept per browser.
// show = as written; peek = each note folds to its header line and opens while the pointer (or focus) is on it;
// hide = note rows are not shown at all. The opacity dims the notes so the code stays in front; hover shows them at full.
var NOTE_MODES = ['show', 'peek', 'hide'], NOTE_NAME = { show: '顯示', peek: '收合', hide: '隱藏' };
var NOTES = NOTE_MODES.indexOf(lsGet('dg.notes', '')) > 0 ? lsGet('dg.notes', '') : 'show';
var NOTEOP = Math.min(1, Math.max(0.3, parseFloat(lsGet('dg.noteop', '')) || 1));
function applyNotes() {
  var r = document.documentElement;
  r.classList.toggle('notes-peek', NOTES === 'peek'); r.classList.toggle('notes-hide', NOTES === 'hide');
  r.style.setProperty('--note-op', String(NOTEOP));
}
applyNotes();
function setNotes(m) {
  NOTES = NOTE_MODES.indexOf(m) >= 0 ? m : 'show'; lsSet('dg.notes', NOTES === 'show' ? '' : NOTES);
  applyNotes(); window.dispatchEvent(new Event('resize'));
}
function cycleNotes() { setNotes(NOTE_MODES[(NOTE_MODES.indexOf(NOTES) + 1) % NOTE_MODES.length]); }
// Which kinds of code note to show (page-wide, side window too). Each of 改了什麼／怎麼改／為什麼／語法 is switched on
// or off by itself (keys 1–4, or its toolbar letter); v flips between showing every kind and the last chosen set.
// 好處 follows 為什麼; 說明 (no kind) shows only while every kind is on; 問題 and 風險 always show. Station callouts are
// never filtered. Applied by CSS through html.nkoff-<kind>, so no block is rebuilt. dg.nkoff = kinds switched off,
// dg.nklast = the set v goes back to.
var NKSW = ['what', 'how', 'why', 'syntax'];
function nkList(v) { return String(v || '').split(',').filter(function (k) { return NKSW.indexOf(k) >= 0; }); }
var NKOFF = nkList(lsGet('dg.nkoff', '')), NKLAST = nkList(lsGet('dg.nklast', ''));
function applyNkind() {
  var r = document.documentElement;
  NKSW.forEach(function (k) { r.classList.toggle('nkoff-' + k, NKOFF.indexOf(k) >= 0); });
  r.classList.toggle('nkf', NKOFF.length > 0);
  nkRows(document);
}
// a note row whose notes are all hidden goes too, so the code above and below it joins up
function nkRows(root) {
  root.querySelectorAll('tr.nrow').forEach(function (tr) {
    tr.classList.remove('nkx');
    if (!NKOFF.length) return;
    tr.classList.toggle('nkx', ![].some.call(tr.querySelectorAll('td.nt .nb'), function (nb) { return getComputedStyle(nb).display !== 'none'; }));
  });
}
function setNkoff(list) {
  NKOFF = NKSW.filter(function (k) { return list.indexOf(k) >= 0; });
  if (NKOFF.length) NKLAST = NKOFF.slice();
  lsSet('dg.nkoff', NKOFF.join(',')); lsSet('dg.nklast', NKLAST.join(','));
  applyNkind(); window.dispatchEvent(new Event('resize'));
}
function toggleNk(k) { setNkoff(NKOFF.indexOf(k) >= 0 ? NKOFF.filter(function (x) { return x !== k; }) : NKOFF.concat(k)); }
function flipNk() { setNkoff(NKOFF.length ? [] : NKLAST); }
applyNkind();
// a gutter badge: open or close the hidden notes it stands for (they sit in the note rows of the same card)
document.addEventListener('click', function (e) {
  var bd = e.target.closest && e.target.closest('.nbd'); if (!bd) return;
  var on = !bd.classList.contains('on'), b = bd.closest('.blk') || document;
  bd.classList.toggle('on', on);
  bd.dataset.nids.split(',').forEach(function (id) { var nb = b.querySelector('.nb[data-nid="' + id + '"]'); if (nb) nb.classList.toggle('open', on); });
  nkRows(b); window.dispatchEvent(new Event('resize'));
});
// how many notes of kind k are hidden now (for the toolbar tooltips)
function hiddenNotes(k) {
  var sel = k === 'why' ? '.nk-why,.nk-good' : '.nk-' + k;
  return [].filter.call(document.querySelectorAll('td.nt .nb'), function (nb) { return nb.matches(sel) && getComputedStyle(nb).display === 'none'; }).length;
}
function setNoteOp(v) { NOTEOP = Math.round(Math.min(1, Math.max(0.3, v)) * 10) / 10; lsSet('dg.noteop', NOTEOP === 1 ? '' : String(NOTEOP)); applyNotes(); }
function setUi(v) { UI = Math.round(Math.min(1.4, Math.max(0.9, v)) * 100) / 100; lsSet('dg.ui', UI === 1 ? '' : String(UI)); applySizes(); }
function mkBlock(ref, notes, opts) {
  var r = resolve(ref); if (!r) return null;
  var f = r.file, g = (D.guideFiles || {})[f.path] || (G.files || {})[f.path] || {}, d = document.createElement('div');
  d.className = 'blk'; d.dataset.file = f.id; d.dataset.hunk = r.hunk ? r.hunk.id : ''; d._scope = opts && opts.hunks || (r.hunk ? [r.hunk.id] : null); d._notes = notes || []; d._gaps = {}; d._ov = null; d._fv = null; d._unfold = {}; d._hunkClosed = {}; d._selectedHunk = null;
  var open = (opts && opts.forceOpen) || !(f.generated || FOLD_ROLES[roleOf(f)]);
  d.dataset.open = open ? '1' : '0';
  var tags = (f.generated && roleOf(f) !== '產生檔' ? '<span class="flag">產生檔</span>' : '') + (f.large ? '<span class="flag">' + (MOD ? '大檔案' : '大修改') + '</span>' : '') + (f._fmt && f._fmt === f.additions + f.deletions ? '<span class="flag">僅格式化</span>' : '');
  var stat = MOD ? '<span class="st">' + (f.loc || 0) + ' 行</span>' : '<span class="st">' + h(f.status) + '</span><span class="add">+' + f.additions + '</span><span class="del">−' + f.deletions + '</span>';
  d.innerHTML = '<div class="fh">' + roleTag(f) + '<span class="p">' + h(f.path) + (r.hunk ? ' <span class="st">' + h(r.hunk.id) + '</span>' : '') + '</span>' + stat + tags
    + '<span class="sp"></span>' + (typeof qaBtn === 'function' ? qaBtn('f') : '') + '<a href="#files/' + f.id + '" data-nohead="1">依檔案檢視</a><button type="button" class="pk" data-peek="' + h(f.id) + '" title="在右側視窗看整個檔案與全部說明（核心＋細部），不離開目前頁面">側窗</button><button type="button" class="tg"></button><button type="button" class="fv"></button><button type="button" class="fd">' + (open ? '收合' : '展開') + '</button></div>'
    // what the file is and what it is for: whole-file views only (side window, files tab), not every station snippet
    + (opts && opts.forceOpen && g.purpose ? '<div class="fpur"><b>這個檔案：</b>' + inl(g.purpose) + '</div>' : '')
    + (f.generated && (g.explain || g.summary) ? '<div class="explain">' + (g.summary ? '<b>' + inl(g.summary) + '</b>' : '') + md(g.explain) + '</div>' : '')
    + '<div class="bd" style="position:relative"></div><div class="rz" title="拖曳調整所有 diff 寬度，雙擊還原"></div>';
  var fh = d.querySelector('.fh'), bd = d.querySelector('.bd'), fd = d.querySelector('.fd'), tg = d.querySelector('.tg');
  bd.style.display = open ? '' : 'none';
  tg.textContent = '顯示：' + (modeOf(d) === 'sbs' ? '並排' : '單欄');
  var fv = d.querySelector('.fv'); fv.textContent = fvLabel(d);
  // a block that gets shorter while its top is above the screen would leave the reader far below it:
  // bring its header back to the top of the screen
  function keepTop(fn) {
    fn();
    if (d.closest('.dg-peek')) return; // the side window scrolls by itself, the page must not move
    var r = d.getBoundingClientRect(), tabs = document.querySelector('.tabbar'), off = (tabs ? tabs.offsetHeight : 0) + 8;
    if (r.top < off) window.scrollBy(0, r.top - off);
  }
  d.keepTop = keepTop;
  fv.addEventListener('click', function () {
    var shrink = fullOf(d) && d.dataset.open === '1';
    d._fv = !fullOf(d); d._unfold = {};
    if (d.dataset.open !== '1') setOpen(true); else if (shrink) keepTop(function () { fillBlock(d); }); else fillBlock(d);
  });
  // lazy: hand rendering to the viewport observer (expand-all), instead of rendering now
  function setOpen(v, lazy) { d.dataset.open = v ? '1' : '0'; bd.style.display = v ? '' : 'none'; fd.textContent = v ? '收合' : '展開'; if (v) { if (lazy && io) io.observe(d); else fillBlock(d); } }
  d.setOpen = setOpen;
  // one file opened or closed by the reader: flash its header, because closing can move the page (keepTop)
  // and the eye has to find the file again. Not used by collapse-all / expand-all.
  function toggle() {
    if (d.dataset.open === '1') keepTop(function () { setOpen(false); }); else setOpen(true);
    fh.classList.remove('flash'); void fh.offsetWidth; fh.classList.add('flash');
  }
  d.toggle = toggle;
  fh.addEventListener('click', function (e) {
    var t = e.target; if (t.tagName === 'A' || (t.tagName === 'BUTTON' && t !== fd)) return;
    toggle();
  });
  tg.addEventListener('click', function () { d._ov = modeOf(d) === 'sbs' ? 'inline' : 'sbs'; if (d.dataset.open !== '1') setOpen(true); else fillBlock(d); });
  // the column scrollbars move their column's text; a sideways wheel / trackpad swipe over code drives that column's scrollbar
  bd.addEventListener('scroll', function (e) {
    var t = e.target, s = t.classList && (t.classList.contains('sxl') ? '--sxl' : t.classList.contains('sxr') ? '--sxr' : '');
    if (s) d.style.setProperty(s, -t.scrollLeft + 'px');
  }, true);
  bd.addEventListener('wheel', function (e) {
    var dx = e.deltaX || (e.shiftKey ? e.deltaY : 0), td = dx && !d.classList.contains('wrapall') && e.target.closest && e.target.closest('td.code,td.m');
    if (!td) return;
    var sc = bd.querySelector(td.hasAttribute('data-n') ? '.sxr' : '.sxl');
    if (!sc || sc.style.display === 'none' || sc.scrollWidth <= sc.clientWidth) return;
    var x0 = sc.scrollLeft; sc.scrollLeft += dx;
    if (sc.scrollLeft !== x0) e.preventDefault();
  }, { passive: false });
  bd.addEventListener('click', function (e) {
    var bt = e.target.closest && e.target.closest('button[data-hunk-toggle],button[data-hunk-open],button[data-gap],button[data-fold],button[data-refold]'); if (!bt) return;
    if (bt.dataset.hunkToggle || bt.dataset.hunkOpen) {
      var id = bt.dataset.hunkToggle || bt.dataset.hunkOpen;
      d._selectedHunk = id; // x (toolbar shortcuts) acts on the last hunk the reader toggled
      if (d._hunkClosed[id]) delete d._hunkClosed[id]; else d._hunkClosed[id] = 1;
      d.keepTop(function () { fillBlock(d, true); });
      var buttons = bd.querySelectorAll('button[data-hunk-toggle]');
      for (var i = 0; i < buttons.length; i++) if (buttons[i].dataset.hunkToggle === id) { buttons[i].focus(); break; }
    } else if (bt.dataset.fold) { d._unfold[bt.dataset.fold] = 1; fillBlock(d, true); }
    else if (bt.dataset.refold) { delete d._unfold[bt.dataset.refold]; fillBlock(d, true); }
    else gapClick(d, bt);
  });
  if (FS[f.id]) d.style.setProperty('--fs-code', FS[f.id] + 'px');
  applyFmtHide(d);
  if (open) { if (io) io.observe(d); else fillBlock(d); }
  BLOCKS.push(d);
  return d;
}
// Global toggle: applies to every block and clears per-block overrides.
function setGlobalMode(m) {
  VIEW.mode = m; lsSet('dg.mode', m);
  BLOCKS.forEach(function (b) { b._ov = null; if (b.isConnected && b.dataset.open === '1' && b.dataset.done === '1') fillBlock(b, true); else if (b.querySelector('.tg')) b.querySelector('.tg').textContent = '顯示：' + (m === 'sbs' ? '並排' : '單欄'); });
}
// Global focus/full: clears per-block overrides; re-renders open blocks lazily as they scroll into view.
function setGlobalFull(v) {
  VIEW.full = v; lsSet('dg.full', v ? '1' : '');
  BLOCKS.forEach(function (b) {
    b._fv = null; b._unfold = {}; b.querySelector('.fv').textContent = fvLabel(b);
    if (b.isConnected && b.dataset.open === '1' && b.dataset.done === '1') { b.dataset.done = '0'; if (io) io.observe(b); else fillBlock(b, true); }
  });
}
// A block holds nothing but formatting: every changed line it shows is format-only and no note of the block sits in this file.
function fmtOnlyBlock(b) {
  var f = byId[b.dataset.file], hk = b.dataset.hunk ? hunkById[b.dataset.hunk][1] : null;
  if (!f._fmt) return false;
  if ((b._notes || []).some(function (n) { var hb = hunkById[n.hunk]; return n.hunk === f.id || n.hunk === f.path || (hb && hb[0] === f && (!b._scope || b._scope.indexOf(hb[1].id) >= 0)); })) return false;
  if (b._scope) return f.hunks.filter(function (x) { return b._scope.indexOf(x.id) >= 0; }).every(function (x) { return x.lines.every(function (l) { return l.t === ' ' || l.f; }); });
  if (!hk) return f._fmt === f.additions + f.deletions;
  return hk.lines.every(function (l) { return l.t === ' ' || l.f; });
}
// with "hide format-only changes" on, a block that holds nothing else disappears from the page
function applyFmtHide(b) { b.style.display = VIEW.hideFmt && fmtOnlyBlock(b) ? 'none' : ''; }
// Global "hide format-only changes" checkbox (rendered in the page header only when FMT_TOTAL > 0).
function setGlobalFmt(v) {
  VIEW.hideFmt = v; lsSet('dg.hidefmt', v ? '1' : '');
  BLOCKS.forEach(function (b) {
    b._unfold = {}; applyFmtHide(b);
    if (b.isConnected && b.dataset.open === '1' && b.dataset.done === '1') { b.dataset.done = '0'; if (io) io.observe(b); else fillBlock(b, true); }
  });
}
document.addEventListener('change', function (e) { if (e.target && e.target.id === 'fmtck') setGlobalFmt(e.target.checked); });

// ---- drag: shared width, split ----
(function () {
  var docEl = document.documentElement;
  function drag(e, onMove, onEnd) {
    e.preventDefault(); var t = e.target; try { t.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    function mv(ev) { onMove(ev); }
    function up(ev) { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); onEnd(ev); }
    t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up);
  }
  document.addEventListener('pointerdown', function (e) {
    var rz = e.target.closest && e.target.closest('.blk>.rz');
    if (rz) {
      var blk = rz.parentNode, x0 = e.clientX, w0 = blk.getBoundingClientRect().width;
      blk.classList.add('rzing');
      drag(e, function (ev) { var w = Math.max(640, Math.min(window.innerWidth - 8, w0 + ev.clientX - x0)); docEl.style.setProperty('--diff-width', w + 'px'); },
        function () { blk.classList.remove('rzing'); lsSet('dg.w', String(parseFloat(getComputedStyle(blk).width))); });
      return;
    }
    var sp = e.target.closest && e.target.closest('.sph');
    if (sp) {
      var bd = sp.parentNode;
      drag(e, function (ev) { var rc = bd.getBoundingClientRect(); setSplit(Math.max(0.2, Math.min(0.8, (ev.clientX - rc.left - 52) / (rc.width - 104))), false); },
        function () { lsSet('dg.split', getComputedStyle(docEl).getPropertyValue('--split-n').trim()); });
    }
  });
  document.addEventListener('dblclick', function (e) {
    if (e.target.closest && e.target.closest('.blk>.rz')) { docEl.style.removeProperty('--diff-width'); lsSet('dg.w', ''); }
    else if (e.target.closest && e.target.closest('.sph')) { setSplit(0.5, true); }
  });
})();

// ---- keyboard shortcut set ('std' or 'vim', remembered per browser); the toolbar block below fills in
// setKeys (switch sets) and keyHelp (open/close the ? help), which the display settings panel in js-app.js calls ----
var KEYSET = lsGet('dg.keys', '') === 'vim' ? 'vim' : 'std', setKeys = function () {}, keyHelp = function () {};
// ---- floating toolbar: controls the block nearest the viewport's vertical center; while the side window is open, its block ----
(function () {
  var tb = document.getElementById('dtb'); if (!tb) return;
  // pinned: the card chosen with n / Shift+n (or clicked); it stays current while any of it is on screen,
  // so several folded cards in view do not make the next jump guess from the viewport center
  var cur = null, raf = 0, pinned = null;
  function q(s) { return tb.querySelector(s); }
  function midY() { return window.innerHeight / 2; }
  function peekBlk() { return document.querySelector('.dg-peek:not([hidden]) .blk'); }
  function onScreen(b) {
    if (!b || !b.isConnected || !b.offsetParent) return false;
    var r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight;
  }
  // A station card of 依情境 (.card.fold) is a target too: the toolbar then acts on the station (o folds it) and the
  // code-only buttons are disabled. Its own part is the heading and text above its first visible code card; the code
  // cards inside a folded station are display:none (no offsetParent), so picking, n / Shift+n and ] / [ skip them.
  function isSt(b) { return !!b && b.classList.contains('card'); }
  function stations() { return [].filter.call(document.querySelectorAll('.card.fold'), function (c) { return c.offsetParent && !c.closest('.dg-peek'); }); }
  function zone(b) {
    var r = b.getBoundingClientRect(); if (!isSt(b)) return r;
    var bs = b.querySelectorAll('.blk'), bot = r.bottom;
    for (var i = 0; i < bs.length; i++) if (bs[i].offsetParent) { bot = bs[i].getBoundingClientRect().top; break; }
    return { top: r.top, bottom: bot };
  }
  function pick() {
    var pb = peekBlk(); if (pb) return pb;
    if (onScreen(pinned)) return pinned;
    pinned = null;
    var y = midY(), best = null, bd = Infinity;
    BLOCKS.concat(stations()).forEach(function (b) {
      if (!b.isConnected || !b.offsetParent) return;
      var r = zone(b); if (r.bottom < 0 || r.top > window.innerHeight) return;
      var d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bd) { bd = d; best = b; }
    });
    return best;
  }
  // the station's number and title, without its change tag and chips
  function stName(c) {
    var h3 = c.querySelector('.prose>h3'), n = h3 && h3.querySelector('.num');
    var t = h3 ? [].filter.call(h3.childNodes, function (x) { return x.nodeType === 3; }).map(function (x) { return x.textContent; }).join('').trim() : '';
    return '站 ' + (n ? n.textContent + ' ' : '') + t;
  }
  var CODE = ['peek', 'mode', 'full', 'wrap', 'u20', 'uall', 'd20', 'dall', 'c20', 'call', 'fs-', 'fsv', 'fs+'];
  // The hunk that x, u, d and c act on: the one chosen with ] / [ / x while it is still on screen,
  // else the hunk header nearest above the reading line, else the first one. Null when the card has no hunk headers.
  function targetHunk(b) {
    var bs = b.querySelectorAll('button[data-hunk-toggle]'); if (!bs.length) return null;
    for (var i = 0; i < bs.length; i++) if (bs[i].dataset.hunkToggle === b._selectedHunk) {
      var end = bs[i + 1] ? bs[i + 1].getBoundingClientRect().top : b.getBoundingClientRect().bottom;
      if (bs[i].getBoundingClientRect().top < window.innerHeight && end > 0) return bs[i];
    }
    var y = midY(), btn = bs[0];
    for (var j = 0; j < bs.length; j++) if (bs[j].getBoundingClientRect().top <= y) btn = bs[j];
    return btn;
  }
  // Gap rows of the target hunk, plus the reading line inside it. The hunk owns its own skipped lines (data-fold /
  // data-refold) and the two between-hunk gaps around it (data-gap j above, j+1 below), so the lines between two
  // hunks belong to both neighbours: u on the lower one and d on the upper one open that gap from their own side.
  // Without hunk headers: the whole card.
  function hunkGaps(b) {
    var t = targetHunk(b), all = b.querySelectorAll('tr.h, tr.gap'), out = [], top = null, bot = null;
    if (!t) { out = [].filter.call(all, function (r) { return r.classList.contains('gap'); }); return { rows: out, y: midY() }; }
    var heads = [].filter.call(all, function (r) { return r.classList.contains('h'); }), head = t.closest('tr'), j = heads.indexOf(head), n = -1;
    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      if (r.classList.contains('h')) { n++; continue; }
      var g = r.querySelector('[data-gap]');
      if (g ? +g.dataset.gap === j || +g.dataset.gap === j + 1 : Math.max(n, 0) === j) out.push(r);
    }
    top = Math.min((out[0] || head).getBoundingClientRect().top, head.getBoundingClientRect().top);
    bot = heads[j + 1] ? heads[j + 1].getBoundingClientRect().top : b.getBoundingClientRect().bottom;
    // the center line while it falls inside the hunk; else the middle of the hunk's visible part (a short hunk
    // seen whole has its top gap above that line and its bottom gap below it)
    var y = midY();
    if (y < top || y > bot) y = (Math.max(top, 0) + Math.min(bot, window.innerHeight)) / 2;
    return { rows: out, y: y };
  }
  // in the target hunk: the fold nearest above (dir<0) or below (dir>0) the reading line; none on that side: nothing
  // (d on the last hunk must not open lines above it)
  function gapRow(b, dir) {
    if (!b || b.dataset.open !== '1') return null;
    var hg = hunkGaps(b), y = hg.y, rows = hg.rows.filter(function (r) { return r.querySelector('button[data-fold],button[data-act=all]'); }), hit = null;
    if (!rows.length) return null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i].getBoundingClientRect(), c = r.top + r.height / 2;
      if (dir < 0 && c < y) hit = rows[i];
      if (dir > 0 && c >= y) return rows[i];
    }
    return hit;
  }
  // in the target hunk: the row nearest the center line that can fold something back
  var UN = 'button[data-act=undown],button[data-act=unup],button[data-refold]';
  function unRow(b) {
    if (!b || b.dataset.open !== '1') return null;
    var hg = hunkGaps(b), y = hg.y, rows = hg.rows, best = null, bd = Infinity;
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].querySelector(UN)) continue;
      var r = rows[i].getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - y);
      if (d < bd) { bd = d; best = rows[i]; }
    }
    return best;
  }
  function collapse(all) {
    if (all) { var c0 = cur; c0.keepTop(function () { c0._gaps = {}; c0._unfold = {}; fillBlock(c0, true); }); return update(); }
    var row = unRow(cur); if (!row) return;
    row.querySelector(UN).click(); update();
  }
  function expand(dir, all) {
    var row = gapRow(cur, dir); if (!row) return;
    // GitLab convention: "up" reveals the lines nearest the following hunk, "down" those after the previous one
    var acts = all ? ['all'] : dir < 0 ? ['up', 'down', 'all'] : ['down', 'up', 'all'], btn = row.querySelector('button[data-fold]');
    for (var i = 0; !btn && i < acts.length; i++) btn = row.querySelector('button[data-act=' + acts[i] + ']');
    if (!btn) return;
    var h0 = cur.offsetHeight;
    btn.click();
    if (dir < 0) { var dy = cur.offsetHeight - h0, pc = cur.closest('.dg-peek .pc'); if (pc) pc.scrollTop += dy; else window.scrollBy(0, dy); } // keep the line being read in place
    update();
  }
  function update() {
    raf = 0;
    var b = pick();
    if (b !== cur) { if (cur) cur.classList.remove('cur'); cur = b; if (cur) cur.classList.add('cur'); }
    // a hidden toolbar still tracks the current block and its button states, so the shortcuts keep working
    tb.hidden = !cur || OFF; if (!cur) return;
    var st = isSt(cur), open = st ? !cur.classList.contains('shut') : cur.dataset.open === '1', C = VIEW.tb === 'compact' || fitC;
    tb.classList.toggle('compact', C);
    // on a station the code-only buttons do nothing; the code-card branches below set their own states again
    CODE.forEach(function (a) { q('[data-tb="' + a + '"]').disabled = st; });
    if (st) { var sn = stName(cur); q('.nm').textContent = sn; q('.nm').title = nmTip(sn); }
    else {
      // the whole file name, plus the folders that tell same-named files apart (FLABEL, js-app.js)
      var f = byId[cur.dataset.file], fl = typeof FLABEL !== 'undefined' && FLABEL[f.id];
      q('.nm').textContent = fl ? (fl.dir ? fl.dir + '/' : '') + fl.name : f.path; q('.nm').title = nmTip(f.path);
    }
    // full text, or a symbol in compact mode; the tooltip always carries the full meaning
    var lab = function (a, full, short) { var el = q('[data-tb="' + a + '"]'); if (el.dataset.tip == null) el.dataset.tip = el.title || ''; el.textContent = C ? short : full; el.title = (el.dataset.tip || full) + keyTip(a); };
    lab('open', st ? (open ? '收合這一站' : '展開這一站') : (open ? '收合檔案' : '展開檔案'), open ? '▾' : '▸');
    var inPeek = !!cur.closest('.dg-peek');
    lab('peek', inPeek ? '關閉側窗' : '開側窗', inPeek ? '✕' : '⧉');
    q('[data-tb=peek]').classList.toggle('on', inPeek);
    lab('mode', modeOf(cur) === 'sbs' ? '改單欄' : '改並排', modeOf(cur) === 'sbs' ? '▤' : '◫');
    q('[data-tb=mode]').disabled = st || MOD; // module mode is single column only
    lab('full', fullOf(cur) ? '只看重點' : '看完整', fullOf(cur) ? '◎' : '▣');
    lab('wrap', wrapOf(cur) ? '不換行' : '自動換行', wrapOf(cur) ? '→' : '↩');
    lab('notes', '說明：' + NOTE_NAME[NOTES], NOTES === 'show' ? '✎' : NOTES === 'peek' ? '…' : '⊘');
    q('[data-tb=notes]').classList.toggle('on', NOTES !== 'show');
    NKSW.forEach(function (k) {
      var a = 'nk-' + k, el = q('[data-tb=' + a + ']'), off = NKOFF.indexOf(k) >= 0, ch = KL[k].charAt(0);
      lab(a, ch, ch); el.classList.toggle('off', off); el.setAttribute('aria-pressed', String(!off));
      el.title = '「' + KL[k] + '」說明：' + (off ? '已關，隱藏 ' + hiddenNotes(k) + ' 則（行號左邊的徽章點一下可打開）' : '顯示中') + '。點一下開／關' + keyTip(a) + '\n按 v 在「全部」和上次的組合之間切換；問題、風險一律顯示';
    });
    lab('u20', '↑20', '↑'); lab('uall', '↑全部', '⇈'); lab('d20', '↓20', '↓'); lab('dall', '↓全部', '⇊');
    lab('c20', '收回20', '−'); lab('call', '全部收回', '⊖');
    var up = !!gapRow(cur, -1), dn = !!gapRow(cur, 1);
    q('[data-tb=u20]').disabled = q('[data-tb=uall]').disabled = !up;
    q('[data-tb=d20]').disabled = q('[data-tb=dall]').disabled = !dn;
    var un = !!unRow(cur);
    q('[data-tb=c20]').disabled = !un;
    q('[data-tb=call]').disabled = !(un || Object.keys(cur._unfold || {}).length);
    q('[data-tb=fsv]').textContent = fsOf(cur) + 'px';
    place();
    fit();
  }
  // Fitting the toolbar into its pane, measured again only when the room or the file name changes:
  // 1. full-text labels; 2. icons (fitC) when they do not fit; 3. still too wide: button groups move into the ⋯ menu,
  // least used first (展開摺疊, then 字級, then 顯示). The decision is kept, so scrolling does not move buttons around.
  var fitC = false, fsig = '', fitting = false, FOLD = ['expand', 'fs', 'view'];
  function over() { return tb.scrollWidth > tb.clientWidth + 1; }
  function fit() {
    var sig = tb.style.maxWidth + '|' + VIEW.tb + '|' + OFF + '|' + q('.nm').textContent;
    if (fitting || sig === fsig) return;
    fitting = true; fsig = sig;
    FOLD.forEach(function (g) { q('[data-slot=' + g + ']').appendChild(q('.tgp[data-grp=' + g + ']')); });
    q('.more-w').hidden = true; menu(false);
    fitC = false; update();
    if (over()) { fitC = true; update(); }
    for (var i = 0; i < FOLD.length && over(); i++) {
      q('.more-w').hidden = false;
      q('[data-mslot=' + FOLD[i] + ']').appendChild(q('.tgp[data-grp=' + FOLD[i] + ']'));
    }
    fitting = false;
  }
  function menu(open) {
    var m = q('.tbmenu'); if (!m) return;
    m.hidden = !open; q('[data-tb=more]').setAttribute('aria-expanded', String(open));
  }
  document.addEventListener('click', function (e) { if (!q('.tbmenu').hidden && !e.target.closest('.more-w')) menu(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu(false); });
  // Hidden toolbar (half-round tab on its left, or t): a sidebar-corner button brings it back. Remembered per browser.
  // tb-off on <html> lowers the long-line scrollbars (.sxb) that otherwise sit above the toolbar.
  var OFF = lsGet('dg.tboff', '') === '1', show = document.querySelector('[data-ui=tbshow]');
  function setOff(v) {
    OFF = v; lsSet('dg.tboff', v ? '1' : '');
    document.documentElement.classList.toggle('tb-off', v);
    if (show) show.hidden = !v;
    update();
  }
  document.documentElement.classList.toggle('tb-off', OFF); if (show) show.hidden = !OFF;
  if (show) show.addEventListener('click', function () { setOff(false); });
  // Center the toolbar over the pane that holds the current block: the side window, or the main column
  // between the sidebar and the side window. So it never straddles both panes or covers the sidebar.
  function place() {
    var pk = cur.closest('.dg-peek'), L, R;
    if (pk) { var r = pk.getBoundingClientRect(); L = r.left; R = r.right; }
    else {
      var toc = document.querySelector('.dg-toc'), tr = toc && toc.offsetParent ? toc.getBoundingClientRect() : null;
      var op = document.querySelector('.dg-peek:not([hidden])');
      L = tr && tr.width && getComputedStyle(toc).position === 'sticky' ? tr.right : 0;
      R = op ? op.getBoundingClientRect().left : document.documentElement.clientWidth;
    }
    tb.style.left = Math.round((L + R) / 2) + 'px';
    tb.style.maxWidth = Math.max(200, Math.round(R - L - 24)) + 'px';
  }
  function setFs(v) {
    var id = cur.dataset.file;
    if (v === CODEFS) delete FS[id]; else FS[id] = v;
    // the same file can appear in several stations: resize every block of this file
    // the side window's block is not in BLOCKS
    BLOCKS.concat(peekBlk() || []).forEach(function (b) { if (b.dataset.file === id) { if (v === CODEFS) b.style.removeProperty('--fs-code'); else b.style.setProperty('--fs-code', v + 'px'); } });
  }
  // n / Shift+n: the next or previous file card of the current tab, in page order; no wrap at either end.
  // The card's header lands just below the sticky tab bar and takes keyboard focus.
  function jump(dir) {
    if (peekBlk()) return; // the side window shows one file: there is no next card there
    // code cards and station headings; the code cards of a folded station are hidden, so they drop out here
    var list = BLOCKS.filter(function (b) { return b.isConnected && b.offsetParent && !b.closest('.dg-peek'); }).concat(stations());
    if (!list.length) return;
    list.sort(function (a, b) { return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1; });
    var bar = document.querySelector('.tabbar'), top = (bar ? bar.getBoundingClientRect().bottom : 0) + 8;
    var i = list.indexOf(pinned || cur), next;
    if (i < 0) { // nothing chosen yet: the first card below / last card above the reading line
      for (var k = 0; k < list.length; k++) { var t = list[k].getBoundingClientRect().top; if (dir > 0 ? t > top + 1 : t < top - 1) { next = list[k]; if (dir > 0) break; } }
    } else next = list[i + dir];
    if (!next) return;
    window.scrollBy(0, next.getBoundingClientRect().top - top);
    pinned = next;
    var fh = next.querySelector(isSt(next) ? '.prose>h3' : '.fh'); // a station heading already has tabIndex 0 (Enter folds it)
    if (fh) { if (!isSt(next)) fh.setAttribute('tabindex', '-1'); fh.focus({ preventScroll: true }); }
    update();
  }
  // ] / [: the next or previous hunk header in page order, across cards (folded cards are skipped, folded hunks are not).
  // The header lands just below the tab bar, takes focus, and becomes the hunk that x toggles.
  function jumpHunk(dir) {
    var pb = peekBlk(), scroller = pb && pb.closest('.dg-peek .pc');
    var list = pb ? [pb] : BLOCKS.filter(function (b) { return b.isConnected && b.offsetParent && !b.closest('.dg-peek') && b.dataset.open === '1'; });
    var hs = [];
    list.forEach(function (b) { b.querySelectorAll('button[data-hunk-toggle]').forEach(function (bt) { hs.push({ b: b, bt: bt }); }); });
    if (!hs.length) return;
    hs.sort(function (x, y) { return x.bt.compareDocumentPosition(y.bt) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1; });
    var bar = document.querySelector('.tabbar');
    // the tab bar is sticky: use its stuck height, since at the page top it still sits lower than where it ends up
    var top = scroller ? scroller.getBoundingClientRect().top + 8 : (bar ? bar.offsetHeight : 0) + 8;
    var owner = pb || pinned || cur, i = -1, next;
    if (owner && owner._selectedHunk) for (var k = 0; k < hs.length; k++) if (hs[k].b === owner && hs[k].bt.dataset.hunkToggle === owner._selectedHunk && onScreen(owner)) i = k;
    if (i < 0) { // nothing chosen yet: the first header below / last header above the reading line
      for (var m = 0; m < hs.length; m++) { var t = hs[m].bt.getBoundingClientRect().top; if (dir > 0 ? t > top + 1 : t < top - 1) { next = hs[m]; if (dir > 0) break; } }
    } else next = hs[i + dir];
    if (!next) return;
    // land a quarter of the visible area below the bar, not flush under it, so the eyes need not move to the top edge
    var view = scroller ? scroller.clientHeight : window.innerHeight - top;
    var dy = next.bt.getBoundingClientRect().top - (top + Math.round(view * 0.25));
    if (scroller) scroller.scrollTop += dy; else window.scrollBy(0, dy);
    next.b._selectedHunk = next.bt.dataset.hunkToggle;
    next.b.querySelectorAll('tr.selected').forEach(function (r) { r.classList.remove('selected'); });
    next.bt.closest('tr').classList.add('selected');
    if (!pb) pinned = next.b;
    next.bt.focus({ preventScroll: true });
    update();
  }
  // x: fold or unfold one hunk of the current card: the one last toggled, else the hunk header nearest above the reading line
  function toggleHunk() {
    if (!cur || cur.dataset.open !== '1') return;
    var btn = targetHunk(cur); if (!btn) return;
    var id = btn.dataset.hunkToggle, b0 = cur;
    if (!b0.closest('.dg-peek')) pinned = b0;
    btn.click();
    var nb = b0.querySelectorAll('button[data-hunk-toggle]');
    for (var m = 0; m < nb.length; m++) if (nb[m].dataset.hunkToggle === id) { nb[m].scrollIntoView({ block: 'nearest' }); break; }
    update();
  }
  function later() { if (!raf) raf = requestAnimationFrame(update); }
  tb.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tb]'); if (!t || !cur) return;
    var a = t.dataset.tb;
    if (!cur.closest('.dg-peek')) pinned = cur; // folding the card must not hand "current" to a neighbour
    if (a === 'hide') return setOff(true);
    if (a === 'more') return menu(q('.tbmenu').hidden);
    if (a === 'open') { if (isSt(cur)) toggleCard(cur); else cur.toggle(); } // toggleCard: js-app.js, same as clicking the heading
    else if (a === 'peek') { if (cur.closest('.dg-peek')) closePeek(); else peekFile(cur.dataset.file); }
    else if (a === 'mode') cur.querySelector('.tg').click();
    else if (a === 'full') cur.querySelector('.fv').click();
    else if (a === 'wrap') { cur._wrap = !wrapOf(cur); cur.classList.toggle('wrapall', cur._wrap); sxFit(cur); }
    else if (a === 'notes') { cycleNotes(); if (typeof syncSeg === 'function') syncSeg(); }
    else if (/^nk-/.test(a)) toggleNk(a.slice(3));
    else if (a === 'fsv') setFs(CODEFS);
    else if (a === 'fs-' || a === 'fs+') setFs(Math.min(24, Math.max(10, fsOf(cur) + (a === 'fs+' ? 1 : -1))));
    else if (a === 'u20' || a === 'uall') return expand(-1, a === 'uall');
    else if (a === 'd20' || a === 'dall') return expand(1, a === 'dall');
    else if (a === 'c20' || a === 'call') return collapse(a === 'call');
    update();
  });
  // ---- keyboard: one table for both key sets (dg.keys: 'std' = arrows and page keys, 'vim' = h j k l f b) ----
  // Key names are e.key values: a shifted letter is its capital, any other shifted key is written 'Shift+<key>'.
  // No modifier other than Shift, ignored while typing. run() returning false means nothing happened, so the
  // browser keeps the key (std arrows when the code cannot move sideways). Toolbar rows click their button,
  // so a disabled button stays a no-op and the toolbar's own logic is reused.
  // Up/down and page keys scroll the side window when the current block is in it, else the page.
  function scroll(n) {
    pinned = null; // reading by scrolling again: the current card follows the viewport center
    var box = cur && cur.closest('.dg-peek .pc'), vh = box ? box.clientHeight : window.innerHeight;
    var dy = Math.abs(n) === 1 ? n * 80 : (n > 0 ? 1 : -1) * Math.round(vh * 0.9);
    if (box) box.scrollTop += dy; else window.scrollBy(0, dy);
  }
  // Moves the current card's code sideways (±2: about one column width); in side by side both columns move together,
  // so the same position stays lined up. No effect when the lines wrap or nothing is wider than its column.
  function sideScroll(dir) {
    var bd = cur && cur.dataset.open === '1' && cur.querySelector('.bd'), bars = bd ? bd.querySelectorAll('.sxb .sxl,.sxb .sxr') : [], moved = false;
    for (var i = 0; i < bars.length; i++) {
      var sc = bars[i]; if (sc.style.display === 'none' || sc.parentNode.style.display === 'none' || sc.scrollWidth <= sc.clientWidth) continue;
      var x0 = sc.scrollLeft; sc.scrollLeft += Math.abs(dir) === 1 ? dir * 80 : (dir > 0 ? 1 : -1) * Math.round(sc.clientWidth * 0.8);
      if (sc.scrollLeft !== x0) moved = true;
    }
    return moved;
  }
  function click(a) {
    return function () {
      if (!cur) return false;
      var btn = q('[data-tb="' + a + '"]'); if (!btn || btn.disabled) return false;
      btn.click();
    };
  }
  // std omitted: the same keys in both sets; run omitted: click the toolbar button named by id
  function K(id, group, label, vim, std, run) { return { id: id, group: group, label: label, vim: vim, std: std == null ? vim : std, run: run || click(id) }; }
  var KEYMAP = [
    K('down', '移動', '往下捲一小段', 'j', 'ArrowDown', function () { scroll(1); }),
    K('up', '移動', '往上捲一小段', 'k', 'ArrowUp', function () { scroll(-1); }),
    // J/K: lowercase is a small step, uppercase a big one (same rule as h/l and H/L); f/b kept for less users
    K('pgdn', '移動', '下一頁', ['J', 'f'], 'PageDown', function () { scroll(2); }),
    K('pgup', '移動', '上一頁', ['K', 'b'], 'PageUp', function () { scroll(-2); }),
    K('right', '移動', '程式碼往右', 'l', 'ArrowRight', function () { return sideScroll(1); }),
    K('left', '移動', '程式碼往左', 'h', 'ArrowLeft', function () { return sideScroll(-1); }),
    K('right2', '移動', '程式碼往右一欄寬', 'L', 'Shift+ArrowRight', function () { return sideScroll(2); }),
    K('left2', '移動', '程式碼往左一欄寬', 'H', 'Shift+ArrowLeft', function () { return sideScroll(-2); }),
    K('next', '檔案與區塊', '下一個檔案', 'n', null, function () { jump(1); }),
    K('prev', '檔案與區塊', '上一個檔案', 'N', null, function () { jump(-1); }),
    K('hnext', '檔案與區塊', '下一個區塊', ']', null, function () { jumpHunk(1); }),
    K('hprev', '檔案與區塊', '上一個區塊', '[', null, function () { jumpHunk(-1); }),
    K('hunk', '檔案與區塊', '收合／展開區塊', 'x', null, function () { toggleHunk(); }),
    K('open', '檔案與區塊', '收合／展開檔案（對準站標題時：這一站）', 'o'),
    K('peek', '檔案與區塊', '開／關側窗', 'p'),
    K('peekMax', '檔案與區塊', '最大化／還原側窗', 'P', null, function () { return togglePeekMax(); }),
    K('tb', '檔案與區塊', '顯示／收合工具列', 't', null, function () { setOff(!OFF); }),
    K('mode', '顯示', '並排／單欄', 's'),
    K('full', '顯示', '看完整檔案／只看重點', 'a'),
    K('wrap', '顯示', '長行自動換行', 'w'),
    // works without a current card: the mode is page-wide
    K('notes', '顯示', '說明區塊：顯示 → 收合 → 隱藏', 'i', null, function () { cycleNotes(); if (typeof syncSeg === 'function') syncSeg(); update(); }),
    // page-wide like the notes mode: work without a current card
    K('nk-what', '顯示', '開／關「' + KL.what + '」說明', '1', null, function () { toggleNk('what'); update(); }),
    K('nk-how', '顯示', '開／關「' + KL.how + '」說明', '2', null, function () { toggleNk('how'); update(); }),
    K('nk-why', '顯示', '開／關「為什麼」說明（含好處）', '3', null, function () { toggleNk('why'); update(); }),
    K('nk-syntax', '顯示', '開／關「語法／用法」說明', '4', null, function () { toggleNk('syntax'); update(); }),
    K('nkall', '顯示', '說明種類：全部 ↔ 上次的組合', 'v', null, function () { flipNk(); update(); }),
    K('u20', '顯示', '展開上方摺疊 20 行', 'u'),
    K('uall', '顯示', '展開上方整段摺疊', 'U'),
    K('d20', '顯示', '展開下方摺疊 20 行', 'd'),
    K('dall', '顯示', '展開下方整段摺疊', 'D'),
    K('c20', '顯示', '收回離畫面中央最近的一段展開', 'c'),
    K('call', '顯示', '這個檔案所有展開的行全部收回', 'C'),
    K('fs-', '顯示', '這個檔案的程式碼字變小', '-'),
    K('fs+', '顯示', '這個檔案的程式碼字變大', ['=', '+']),
    K('fsv', '顯示', '這個檔案的程式碼字級還原 14px', '0'),
    K('help', '顯示', '快捷鍵說明', '?', null, function () { keyHelp(); })
  ];
  var KSNAME = { std: '一般版', vim: 'vim 版' }, KNAME = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→' };
  function keysOf(r) { return [].concat(r[KEYSET]); }
  function fmtKey(k) {
    var s = /^Shift\+/.test(k) ? 'Shift+' : '', b = s ? k.slice(6) : k;
    if (/^[A-Z]$/.test(b)) { s = 'Shift+'; b = b.toLowerCase(); }
    return s + (KNAME[b] || b);
  }
  function keyText(r) { return keysOf(r).map(fmtKey).join('／'); }
  function keyTip(a) {
    for (var i = 0; i < KEYMAP.length; i++) if (KEYMAP[i].id === a) return '（快捷鍵 ' + keyText(KEYMAP[i]) + '）';
    return '';
  }
  // the file name's tooltip: where it is, then the moving keys of the current set
  function nmTip(path) {
    return path + '\n快捷鍵（' + KSNAME[KEYSET] + '）：' + KEYMAP.filter(function (r) { return r.group !== '顯示'; }).map(function (r) { return keyText(r) + ' ' + r.label; }).join('、') + '\n按 ? 看全部快捷鍵';
  }
  // the font buttons are not relabelled by update(): their tooltips are refreshed here
  function fsTips() {
    ['fs-', 'fsv', 'fs+'].forEach(function (a) {
      var el = q('[data-tb="' + a + '"]'); if (!el) return;
      if (el.dataset.tip == null) el.dataset.tip = el.title || '';
      el.title = el.dataset.tip + keyTip(a);
    });
  }
  fsTips();
  // ? : the keys of the current set by group; Esc, ? or a click outside the card closes it
  var help = null;
  function helpOpen() { return !!help && !help.hidden; }
  function helpHtml() {
    var s = '<div class="kp" role="dialog" aria-modal="true" aria-label="快捷鍵"><div class="kh"><b>快捷鍵</b><span class="ks">' + KSNAME[KEYSET] + '</span><button type="button" class="kx" data-keyhelp-close aria-label="關閉" title="關閉（Esc）">✕</button></div>';
    ['移動', '檔案與區塊', '顯示'].forEach(function (g) {
      s += '<div class="ph">' + g + '</div><dl>';
      KEYMAP.forEach(function (r) { if (r.group === g) s += '<dt>' + keysOf(r).map(function (k) { return '<kbd>' + h(fmtKey(k)) + '</kbd>'; }).join(' ') + '</dt><dd>' + h(r.label) + '</dd>'; });
      s += '</dl>';
    });
    return s + '<p class="kf">在「顯示設定」切換一般版／vim 版。</p></div>';
  }
  keyHelp = function (open) {
    if (open == null) open = !helpOpen();
    if (!help) {
      help = document.createElement('div'); help.className = 'dg-keys'; help.hidden = true; document.body.appendChild(help);
      help.addEventListener('click', function (e) { if (e.target === help || e.target.closest('[data-keyhelp-close]')) keyHelp(false); });
    }
    if (open) help.innerHTML = helpHtml();
    help.hidden = !open;
  };
  setKeys = function (v) {
    KEYSET = v === 'vim' ? 'vim' : 'std'; lsSet('dg.keys', KEYSET);
    fsTips();
    if (helpOpen()) help.innerHTML = helpHtml();
    update();
  };
  document.addEventListener('keydown', function (e) {
    // registered before the Esc handlers of js-app.js: Esc closes only the help, not also the side window and the panel
    if (helpOpen() && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); keyHelp(false); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    var name = (e.shiftKey && e.key.length > 1 ? 'Shift+' : '') + e.key, row = null;
    for (var i = 0; i < KEYMAP.length && !row; i++) if (keysOf(KEYMAP[i]).indexOf(name) >= 0) row = KEYMAP[i];
    if (!row || (helpOpen() && row.id !== 'help')) return;
    if (row.run() !== false) e.preventDefault();
  });
  // capture: also the side window's own scroll area
  document.addEventListener('scroll', later, { passive: true, capture: true });
  document.addEventListener('keydown', function () { setTimeout(later, 0); }); // Esc closes the side window
  window.addEventListener('resize', later);
  window.addEventListener('hashchange', function () { setTimeout(later, 50); });
  document.addEventListener('click', function (e) {
    var hd = e.target.closest && e.target.closest('.card.fold>.prose>h3');
    var b = hd ? hd.parentNode.parentNode : e.target.closest && e.target.closest('.blk'); if (b && !b.closest('.dg-peek')) pinned = b;
    setTimeout(later, 0);
  });
  window.addEventListener('wheel', function () { pinned = null; }, { passive: true });
  window.addEventListener('touchmove', function () { pinned = null; }, { passive: true });
  setTimeout(later, 100);
})();
