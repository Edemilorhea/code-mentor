// [part] js-router.js: the router, the sidebar scroll spy, and the start of the page. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
    $toc.innerHTML = v.toc; cur = tab; spyOn = null; spyRead = null; fitErs();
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
var spyRaf = 0, spyOn = null, spyRead = null;
function spy() {
  spyRaf = 0;
  var tb = document.querySelector('.tabbar'), y = (tb ? tb.offsetHeight : 0) + 24, on = null, best = -Infinity, last = null, seen = [];
  var atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  Array.prototype.forEach.call($toc.querySelectorAll('a'), function (a) {
    var el = tocTarget(a); if (!el || !el.offsetParent || !a.offsetParent) return; // skip folded folders
    var top = el.getBoundingClientRect().top; last = a; seen.push(a);
    if (top <= y && top > best) { best = top; on = a; }
  });
  // reading position moved to another station: open its group, fold the groups left behind (依情境). The folded
  // stations below are one line each, so at the end of the page their headings can never reach the reading line.
  // There the station after the one being read opens, so scrolling on goes into it; not the last station, which
  // opened while station 1 was still being read and broke the order.
  var read = on;
  if (atEnd && on && cur === 'scenario' && /^s-/.test(on.dataset.jump || '')) {
    var g0 = GROUP_OF[on.dataset.jump.slice(2)];
    for (var i = seen.indexOf(on) + 1; i < seen.length; i++) {
      var j = seen[i].dataset.jump || ''; if (/^s-/.test(j) && GROUP_OF[j.slice(2)] !== g0) { read = seen[i]; break; }
    }
  }
  if (read !== spyRead) { spyRead = read; if (cur === 'scenario' && read && /^s-/.test(read.dataset.jump || '')) autoGroup(read.dataset.jump.slice(2)); }
  if (atEnd && last) on = last; // the last section may be too short to reach the top: light it, but only in the sidebar
  if (on === spyOn) return;
  if (spyOn) spyOn.classList.remove('on');
  spyOn = on; if (!on) return;
  on.classList.add('on');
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
