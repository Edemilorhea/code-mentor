// [part] js-reader.js: the reader's own tools: 看不懂 (copy a pointer) and 已看 (reading progress). Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
// ---- 問答 mount points: the button is drawn on every station heading, file header and note, with the spot it stands
// for in its data. This package has no question UI: the button stays hidden (css-reader.css) until a reading service
// (code-mentor-shelf) adds its own script, which shows it (html.qa-on) and handles the click. ----
function qaBtn(kind) { return '<button type="button" class="qbtn" data-qa="' + kind + '" title="在浮動視窗裡問 AI ' + (kind === 'f' ? '這個檔案' : '這一站') + '的問題，回答也顯示在視窗裡"><span class="qi" aria-hidden="true"></span><span class="qw">問答</span><span class="qc"></span></button>'; }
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
function vwHash(t) { var x = 5381; for (var i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
function vwCode(f, hunks) { var t = f.path + '\n'; hunks.forEach(function (hk) { hk.lines.forEach(function (l) { t += l.t + l.s + '\n'; }); }); return t; }
function vwFp(id) {
  if (VW_FP[id]) return VW_FP[id];
  var s = VW_ST[id], t = '';
  ((s && s.hunks) || []).forEach(function (ref) { var r = resolve(ref); if (r) t += vwCode(r.file, r.hunk ? [r.hunk] : r.file.hunks); });
  return (VW_FP[id] = vwHash(t));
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
// 已看 for a whole file: same store and fingerprint rule as a station, under the key 'f:' + path (so it does not count
// in the station progress). A file marked 已看 is folded in every station card and starts folded when drawn again;
// 依檔案 and the side window open it anyway, because the reader asked for that file. c toggles it for the current file.
function vwFileFp(f) { return VW_FP['f:' + f.id] || (VW_FP['f:' + f.id] = vwHash(vwCode(f, f.hunks))); }
function vwFileHas(f) { var v = VW['f:' + f.path]; return v != null && v === vwFileFp(f); }
function vwFileBox(f) {
  var v = VW['f:' + f.path];
  return '<label class="vwk" title="標成已看：這個檔案在每一站都收合（快捷鍵 c）"><input type="checkbox" data-vwf="' + h(f.id) + '"' + (vwFileHas(f) ? ' checked' : '') + '>已看</label>'
    + (v != null && v !== vwFileFp(f) ? '<span class="chip unverified" title="你標成已看之後，這個檔案的程式碼又改了">看過後有變更</span>' : '');
}
function vwFileSet(fid, on) {
  var f = byId[fid]; if (!f) return;
  if (on) VW['f:' + f.path] = vwFileFp(f); else delete VW['f:' + f.path];
  if (VW_KEEP) lsSet(VW_KEY, JSON.stringify(VW));
  // 依檔案: the file's row and its sidebar link
  document.querySelectorAll('#file-' + fid + '>.frow').forEach(function (r) {
    r.classList.toggle('vwd', on);
    var ck = r.querySelector('[data-vwf]'); if (ck) ck.checked = on;
    var chg = r.querySelector('.chip.unverified'); if (chg) chg.remove();
  });
  document.querySelectorAll('.dg-toc a[data-file="' + fid + '"]').forEach(function (a) { a.classList.toggle('vw', on); });
  document.querySelectorAll('.blk[data-file="' + fid + '"]').forEach(function (b) {
    var ck = b.querySelector('[data-vwf]'); if (ck) ck.checked = on;
    var chg = b.querySelector('.fh .chip.unverified'); if (chg) chg.remove();
    b.classList.toggle('vwd', on);
    if (on && b.dataset.open === '1') b.keepTop(function () { b.setOpen(false); });
    else if (!on && b.dataset.open !== '1' && !(f.generated || FOLD_ROLES[roleOf(f)])) b.setOpen(true); // a file folded by its role stays folded
  });
  window.dispatchEvent(new Event('resize'));
}
document.addEventListener('change', function (e) {
  var d = e.target.dataset || {};
  if (d.vw) vwSet(d.vw, e.target.checked); else if (d.vwf) vwFileSet(d.vwf, e.target.checked);
});
