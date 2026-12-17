// [part] js-files.js: the 依檔案 tab, file folding, the side window, jumps to a line. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
    var row = document.createElement('div'); row.className = 'frow' + (vwFileHas(f) ? ' vwd' : ''); // 已看 (js-reader.js)
    row.innerHTML = '<span class="rt" style="--c:' + ROLE_C[roleOf(f)] + '">' + h(roleOf(f)) + '</span><span class="nm">' + (FSORT === 'size' ? h(f.path) : fileName(f)) + '</span>' + (MOD ? '<span class="meta">' + (f.loc || 0) + ' 行</span>' : '<span class="meta">' + h(f.status) + '</span><span class="add">+' + f.additions + '</span><span class="del">−' + f.deletions + '</span><span class="bar" style="width:' + w + 'px"><span style="width:100%"><i class="a" style="width:' + aw + '%"></i><i class="d" style="width:' + (100 - aw) + '%"></i></span></span>') + flags
      + '<span class="refs">' + refs.map(function (u) { return '<a href="#' + (u.mech ? 'logic' : 'scenario') + '" data-jump="' + (u.mech ? 'm-' : 's-') + h(u.s.id) + '">' + h(u.s.title || u.s.id) + '</a>'; }).join('') + '</span>' + vwFileBox(f) + (g.summary ? '<span class="meta" style="flex-basis:100%">' + inl(g.summary) + '</span>' : '');
    wrap.appendChild(row);
    var holder = document.createElement('div'); wrap.appendChild(holder);
    row.addEventListener('click', function (e) { if (e.target.tagName === 'A' || e.target.closest('.vwk')) return; openFile(wrap, f); });
    wrap._open = function () { return openFile(wrap, f, true); };
    wrap._f = f; FWRAPS.push(wrap);
    var tree = FSORT !== 'size';
    var cls = (tree ? 'fl' : '') + (vwFileHas(f) ? ' vw' : '');
    return { node: wrap, toc: '<a href="#files/' + h(f.id) + '" data-file="' + h(f.id) + '" title="' + h(f.path) + '"' + (cls ? ' class="' + cls.trim() + '"' : '') + '>' + (tree ? fileName(f) : fileLabel(f)) + '</a>' };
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
