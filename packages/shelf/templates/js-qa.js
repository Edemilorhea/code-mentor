// code-mentor-shelf: 頁內問答. Added by the shelf server after the report's own script (lib/server.mjs), so it runs in
// the report's global scope and uses its functions: h, inl, codeHtml, EXT, RULES, lsGet, lsSet, byId, VW_ST.
// The report draws the 問答 buttons (qaBtn in code-mentor's js-reader.js) hidden; this script shows them (html.qa-on).
// A 問答 button on every station heading, file header and note opens a floating chat window for that spot. Each spot
// is one conversation (thread): follow-up questions go to the same thread, so the AI reads them with the earlier ones.
// QA_BASE is this report's API prefix (/r/<id>/), set by the server just before this script.
var QA = null, QA_SEQ = 0, QA_CUR = null, QA_SEEN = Object.create(null);
var QA_SENDING = new Set(), QA_RETRYING = new Map(), QA_FILING = new Set();
function qaOn() { return !!QA && QA_EN; }
function qaBlocked() { return QA.mode === 'serve' && !!QA.error; }
function qaStation(el) { var c = el.closest('.card'); return c && /^s-/.test(c.id) ? c.id.slice(2) : ''; }
function qaHash(s) { var x = 5381; for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36); }
function qaThread(key) {
  return key.length <= 300 ? key : key.slice(0, 2) + qaHash(key) + ':' + qaHash(key.split('').reverse().join(''));
}
function qaAnswers() { var a = Object.create(null); QA.answers.forEach(function (x) { a[x.id] = x; }); return a; }
function qaOf(thread) { return QA.questions.filter(function (q) { return q.thread === thread && !q.archived; }); }
function qaArchivedOf(thread) { return QA.questions.filter(function (q) { return q.thread === thread && q.archived; }); }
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
// `檔名:行號` cites become small superscript numbers; the file and lines show on hover/focus (qaTip).
// QA_BAD holds cites the server could not find in the code: their number is drawn as a warning.
var QA_BAD = [], QA_CITES = null;
var QA_CITE = /<code>([^<]*\.\w+):(\d+(?:-\d+)?(?:[,、]\s*\d+(?:-\d+)?)*)<\/code>/g;
function qaInl(s) { return inl(s).replace(QA_CITE, qaRef); }
function qaCollectCites(root) {
  var selector = 'p,li,th,td,h3,h4,h5,blockquote';
  Array.prototype.forEach.call(root.querySelectorAll(selector), function (block) {
    var refs = Array.prototype.filter.call(block.querySelectorAll('sup.qref'), function (ref) { return ref.closest(selector) === block; });
    if (!refs.length) return;
    refs.forEach(function (ref) {
      var prev = ref.previousSibling, next = ref.nextSibling;
      if (prev && prev.nodeType === 3 && next && next.nodeType === 3) {
        prev.nodeValue = prev.nodeValue.replace(/[（(]\s*$/, '');
        next.nodeValue = next.nodeValue.replace(/^\s*[）)]/, '');
      } else if (prev && prev.nodeType === 3) prev.nodeValue = prev.nodeValue.replace(/[（(]\s*$/, '');
      else if (next && next.nodeType === 3) next.nodeValue = next.nodeValue.replace(/^\s*[）)]/, '');
    });
    var text = block.cloneNode(true);
    Array.prototype.forEach.call(text.querySelectorAll('ul,ol,sup.qref'), function (node) { node.remove(); });
    var explanation = text.textContent.replace(/\s+/g, ' ').trim();
    refs.forEach(function (ref) {
      var item = QA_CITES.byKey[ref.dataset.cite];
      if (explanation && item && item.explanations.indexOf(explanation) < 0) item.explanations.push(explanation);
      ref.remove();
      var nested = block.matches('li') ? block.querySelector('ul,ol') : null;
      block.insertBefore(ref, nested || null);
      block.insertBefore(document.createTextNode(' '), ref);
    });
  });
}
function qaRef(m, file, lines) {
  var raw = file + ':' + lines, key = file.replace(/\\/g, '/') + ':' + lines, bad = false;
  if (!QA_CITES) return m;
  var item = QA_CITES.byKey[key];
  if (!item) { item = QA_CITES.byKey[key] = { key: key, file: file, lines: lines, bad: QA_BAD.indexOf(raw) >= 0, explanations: [] }; QA_CITES.items.push(item); }
  item.bad = item.bad || QA_BAD.indexOf(raw) >= 0;
  item.n = QA_CITES.items.indexOf(item) + 1;
  return '<sup class="qref' + (item.bad ? ' bad' : '') + '" data-cite="' + h(key) + '"><button type="button" aria-label="引用 ' + h(raw) + '" data-tip="' + h(file + ':' + lines + (item.bad ? '\n（對不上程式碼，請自行確認）' : '')) + '">' + item.n + '</button></sup>';
}
function qaTip(e) {
  var ref = e.target.closest && e.target.closest('.qref button'), tip = document.getElementById('qtip');
  if (e.type === 'mouseout' || e.type === 'focusout') {
    var next = e.relatedTarget;
    if (ref && next && ref.contains(next)) return;
    if (tip && (!next || !next.closest || !next.closest('.qref button'))) tip.hidden = true;
    return;
  }
  if (!ref) return;
  if (!tip) { document.body.insertAdjacentHTML('beforeend', '<div class="qtip" id="qtip" role="tooltip" hidden></div>'); tip = document.getElementById('qtip'); }
  tip.textContent = ref.dataset.tip; tip.hidden = false;
  var r = ref.getBoundingClientRect(), w = tip.offsetWidth, ht = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px';
  tip.style.top = (r.top - ht - 8 < 8 ? r.bottom + 8 : r.top - ht - 8) + 'px';
}
['mouseover', 'mouseout', 'focusin', 'focusout'].forEach(function (k) { document.addEventListener(k, qaTip); });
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
  document.body.insertAdjacentHTML('beforeend', '<div class="qmask" id="qmask" hidden></div><section class="qchat" id="qchat" role="dialog" aria-label="問答" hidden><header><div class="qt"><b></b><span></span></div><button type="button" class="qarch" title="清空畫面並收起這段對話；AI 會從頭開始，之後可以還原">封存</button><button type="button" class="qsize"></button><button type="button" class="qclose" aria-label="關閉" title="關閉（Esc）">✕</button></header><div class="qlog" aria-live="polite"></div><footer><div class="qbox"><textarea rows="1" aria-label="你的問題" placeholder="問這裡的問題… Enter 送出、Shift+Enter 換行"></textarea><button type="button" class="qsend" title="送出（Enter）">送出</button></div><div class="qhint"></div></footer></section>');
  p = document.getElementById('qchat');
  var ta = p.querySelector('textarea');
  p.querySelector('.qclose').addEventListener('click', qaClose);
  document.getElementById('qmask').addEventListener('click', qaClose);
  p.querySelector('.qsize').addEventListener('click', function () { QA_FULL = !QA_FULL; lsSet('dg.qafull', QA_FULL ? '' : 'off'); qaSize(); ta.focus(); });
  p.querySelector('.qsend').addEventListener('click', qaSend);
  p.querySelector('.qarch').addEventListener('click', function () { qaFile('archive'); });
  // toggle does not bubble: capture it, so the archived list stays open or closed when the log is drawn again
  p.querySelector('.qlog').addEventListener('toggle', function (e) {
    if (QA_CUR && e.target.isConnected && e.target.matches('.qold')) QA_CUR.oldOpen = e.target.open;
  }, true);
  p.querySelector('.qlog').addEventListener('click', function (e) {
    var retry = e.target.closest('.qretry'), cites = e.target.closest('.qcites-open');
    if (retry && !retry.disabled) qaRetry(retry.dataset.id);
    if (e.target.closest('.qrestore')) qaFile('unarchive');
    if (e.target.closest('.qpurge')) {
      var n = qaArchivedOf(QA_CUR.thread).length;
      if (confirm('永久刪除這段對話已封存的 ' + n + ' 題和回答？刪除後無法復原。')) qaFile('purge');
    }
    if (cites) qaShowCites(cites, QA_CITE_ROWS[cites.dataset.answer] || []);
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
  var dialog = document.getElementById('qcites');
  if (dialog && dialog.open) return;
  e.preventDefault(); e.stopImmediatePropagation(); qaClose();
}, true);
var QA_CITE_ROWS = Object.create(null);
function qaReply(id, a, archived) {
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
  QA_BAD = a.badCites || []; QA_CITES = { items: [], byKey: Object.create(null) };
  var body = failed ? '<div class="qwarn">回答失敗：' + h(a.answer) + '</div>' : qaMd(a.answer);
  var cites = QA_CITES.items; cites.forEach(function (c, i) { c.n = i + 1; });
  if (!failed && cites.length) { var root = document.createElement('div'); root.innerHTML = body; qaCollectCites(root); body = root.innerHTML; }
  QA_CITES = null; QA_BAD = [];
  QA_CITE_ROWS[id] = cites;
  if (cites.length) body = '<div class="qanswer"><button type="button" class="qcites-open" data-answer="' + h(id) + '" title="查看回答引用" aria-label="查看回答引用"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M5 3.25h8M5 8h8M5 12.75h8"/><circle cx="2" cy="3.25" r=".6" fill="currentColor"/><circle cx="2" cy="8" r=".6" fill="currentColor"/><circle cx="2" cy="12.75" r=".6" fill="currentColor"/></svg></button>' + body + '</div>';
  // a bad cite with a numbered footnote is already marked there; the rest stay folded so the warning is not lost
  var unmarked = (a.badCites || []).filter(function (b) { return !cites.some(function (c) { return c.bad && c.file + ':' + c.lines === b; }); });
  if (unmarked.length) body += '<details class="qwarn"><summary>' + unmarked.length + ' 個引用對不上程式碼</summary>' + h(unmarked.join('、')) + '</details>';
  if (meta.length) body += '<small>' + h(meta.join(' · ')) + '</small>';
  if (failed && auto && !archived && !qaBlocked()) body += '<button type="button" class="qretry" data-id="' + h(id) + '">重試</button>';
  return '<div class="qm ai">' + body + '</div>';
}
function qaCiteDialog() {
  var d = document.getElementById('qcites'); if (d) return d;
  document.body.insertAdjacentHTML('beforeend', '<dialog class="qcites" id="qcites" aria-labelledby="qcites-title"><header><b id="qcites-title">回答引用</b><button type="button" class="qcite-close" aria-label="關閉引用">✕</button></header><div class="qcite-list"></div></dialog>');
  d = document.getElementById('qcites');
  d.querySelector('.qcite-close').addEventListener('click', function () { d.close(); });
  d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  d.addEventListener('close', function () { if (d._returnFocus && d._returnFocus.isConnected) d._returnFocus.focus(); });
  return d;
}
function qaShowCites(button, items) {
  var d = qaCiteDialog(), list = d.querySelector('.qcite-list');
  list.replaceChildren();
  items.forEach(function (item) {
    var section = document.createElement('section'), title = document.createElement('h3'), code = document.createElement('code'), content = document.createElement('div');
    section.className = 'qcite-item' + (item.bad ? ' bad' : '');
    title.textContent = item.n; code.textContent = item.file + ':' + item.lines + (item.bad ? '（對不上程式碼，請自行確認）' : ''); title.appendChild(code); section.appendChild(title);
    item.explanations.forEach(function (explanation) { var p = document.createElement('div'); p.className = 'qcite-explanation'; p.textContent = explanation; content.appendChild(p); });
    section.appendChild(content); list.appendChild(section);
  });
  d._returnFocus = button; d.showModal(); d.querySelector('.qcite-close').focus();
}
function qaRender() {
  if (!QA_CUR) return qaBadges();
  var p = qaPanel(), log = p.querySelector('.qlog'), ans = qaAnswers(), qs = qaOf(QA_CUR.thread);
  var old = qaArchivedOf(QA_CUR.thread), filing = QA_FILING.has(QA_CUR.thread), off = filing ? ' disabled' : '';
  function turn(q, archived) {
    return '<div class="qm me">' + h(q.question).replace(/\n/g, '<br>') + '</div>' + qaReply(q.id, ans[q.id], archived);
  }
  var html = old.length ? '<details class="qold"><summary>已封存（' + old.length + ' 題）</summary><div class="qold-actions"><button type="button" class="qrestore"' + off + '>還原</button><button type="button" class="qpurge"' + off + '>永久刪除</button></div><div class="qold-list">'
    + old.map(function (q) { return turn(q, true); }).join('') + '</div></details>' : '';
  html += qs.length ? qs.map(function (q) { return turn(q, false); }).join('')
    : '<p class="qempty">' + (old.length ? '這段對話已封存，接著問會從頭開始。要看舊的內容，請展開上面的「已封存」。' : '還沒有問題。問完會留在這裡，之後再打開這個「問答」可以接著問。') + '</p>';
  if (log.dataset.h !== html) {
    var end = log.scrollTop + log.clientHeight >= log.scrollHeight - 8; log.innerHTML = html; log.dataset.h = html;
    var box = log.querySelector('.qold'); if (box) box.open = !!QA_CUR.oldOpen;
    if (end || !log.dataset.once) { log.scrollTop = log.scrollHeight; log.dataset.once = '1'; }
  }
  p.querySelector('.qarch').disabled = filing || QA_SENDING.has(QA_CUR.thread) || !qs.length || qs.some(function (q) {
    return !ans[q.id] || QA_RETRYING.has(q.id) || typeof (QA.progress && QA.progress[q.id]) === 'string';
  });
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
    await qaPost(QA_BASE + 'api/ask', { thread: c.thread, title: c.title, station: c.station, path: c.path, side: c.side, line: c.line, to: c.to, note: c.note, question: question });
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
    await qaPost(QA_BASE + 'api/retry', { id: id });
    await qaRefresh();
  } catch (_) { c.retryError = '重試未送出，請再試一次。'; }
  finally { QA_RETRYING.delete(id); qaRender(); }
}
// name: archive, unarchive or purge, for the whole conversation of the open window. The draft stays in the textarea.
async function qaFile(name) {
  var c = QA_CUR;
  if (!qaOn() || !c || QA_FILING.has(c.thread)) return;
  QA_FILING.add(c.thread); c.retryError = ''; qaRender();
  try {
    await qaPost(QA_BASE + 'api/' + name, { thread: c.thread });
    await qaRefresh();
  } catch (_) { c.retryError = { archive: '封存', unarchive: '還原', purge: '永久刪除' }[name] + '失敗，請再試一次。'; }
  finally {
    QA_FILING.delete(c.thread); qaRender();
    if (QA_CUR === c) qaPanel().querySelector('textarea').focus();
  }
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
    : (QA.error || (auto ? '問答：AI 會在背景回答。' : st === 'on' ? '問答：AI 在聽。' : '問答：AI 沒在聽，問題會先排隊；請在對話裡請 AI 開始聽（code-mentor-shelf qa wait）。'))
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
  return fetch(QA_BASE + 'api/qa', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (s) {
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
// station cards and note rows are drawn per tab and per block: give the new ones their counts
new MutationObserver(function (changes) {
  if (!qaOn() || qaBadges._t || changes.every(function (m) { return m.target.matches('.qc'); })) return;
  qaBadges._t = setTimeout(function () { qaBadges._t = 0; qaBadges(); }, 50);
}).observe(document.getElementById('main'), { childList: true, subtree: true });
// one event stream per page: the server sends `qa` when this report's questions, answers or progress change.
// It also keeps the server alive: the server stops after every page has been closed for its idle time.
(function () { var ev = new EventSource(QA_BASE + '__events'); ev.addEventListener('qa', qaRefresh); ev.onopen = qaRefresh; })();
qaRefresh();
