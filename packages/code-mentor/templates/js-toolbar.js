// [part] js-toolbar.js: keyboard shortcut sets and the floating toolbar. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
// ---- keyboard shortcut set ('std' or 'vim', remembered per browser); the toolbar block below fills in
// setKeys (switch sets) and keyHelp (open/close the ? help), which the display settings panel in js-page.js calls ----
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
  // The hunk that x, u, d and r act on: the one chosen with ] / [ / x while it is still on screen,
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
      // the whole file name, plus the folders that tell same-named files apart (FLABEL, js-stations.js)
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
      el.title = '「' + KL[k] + '」說明：' + (off ? '已關，隱藏 ' + hiddenNotes(k) + ' 則（行號左邊的徽章點一下可打開）' : '顯示中') + '。點一下開／關' + keyTip(a) + '\n按 v：全部顯示時全部關掉，其他情況全部顯示。只看一種＝先按 v 再按那一種；問題、風險一律顯示';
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
    if (a === 'open') { if (isSt(cur)) toggleCard(cur); else cur.toggle(); } // toggleCard: js-stations.js, same as clicking the heading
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
    // c = check: the 已看 box of the current file, or of the station when the current target is a station heading
    K('seen', '檔案與區塊', '已看／取消已看：目前的檔案（對準站標題時：這一站）', 'c', null, function () {
      if (!cur) return false;
      if (!cur.closest('.dg-peek')) pinned = cur; // folding it must not hand "current" to a neighbour: c again undoes
      if (isSt(cur)) { var id = cur.id.slice(2); vwSet(id, !vwHas(id)); } else vwFileSet(cur.dataset.file, !vwFileHas(byId[cur.dataset.file]));
      update();
    }),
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
    K('nk-info', '顯示', '開／關「說明」（沒有分類的說明）', '5', null, function () { toggleNk('info'); update(); }),
    K('nkall', '顯示', '說明種類：全部顯示 → 全部關掉；其他情況 → 全部顯示', 'v', null, function () { flipNk(); update(); }),
    K('u20', '顯示', '展開上方摺疊 20 行', 'u'),
    K('uall', '顯示', '展開上方整段摺疊', 'U'),
    K('d20', '顯示', '展開下方摺疊 20 行', 'd'),
    K('dall', '顯示', '展開下方整段摺疊', 'D'),
    // r = retract (c is 已看)
    K('c20', '顯示', '收回離畫面中央最近的一段展開', 'r'),
    K('call', '顯示', '這個檔案所有展開的行全部收回', 'R'),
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
    // registered before the Esc handlers of the later parts (js-page.js, js-files.js): Esc closes only the help, not also the side window and the panel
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
