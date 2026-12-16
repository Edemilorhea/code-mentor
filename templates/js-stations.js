// [part] js-stations.js: file labels, station cards, station groups, the 依情境 tab. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
// What the reader is looking at: the page element in the middle of the screen. Auto-fold keeps this one still.
// Anchoring the station that opens instead pushed the reader's text away: going up from the start of station 2 opened
// station 1 above it, and the screen jumped to station 1's heading (3000+ px away) instead of showing its last lines.
function readingAnchor(fallback) {
  var m = $main.getBoundingClientRect(), el = document.elementFromPoint(m.left + m.width / 2, window.innerHeight / 2);
  return el && $main.contains(el) ? el : fallback;
}
// the reader reached station `sid`: open its group, close the groups that are out of view.
// The text being read stays where it is on screen: open first, then close only groups that are off screen.
function autoGroup(sid) {
  var g = GROUP_OF[sid]; if (!g) return;
  if (!STFOLD) { eachSg(g, function (el) { el.classList.remove('shut'); }); return; }
  if (g === ACTIVE && !groupShut(g)) return;
  ACTIVE = g;
  var tb = document.querySelector('.tabbar'), top = tb ? tb.getBoundingClientRect().bottom : 0;
  var anchor = readingAnchor(cardOf(sid));
  keepAnchor(anchor, function () { setGroup(g, true, false); });
  keepAnchor(anchor, function () {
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
        // toolbar's focus frame on a main station spans the whole box (css-shell.css .stg)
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
