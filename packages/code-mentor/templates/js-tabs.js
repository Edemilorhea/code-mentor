// [part] js-tabs.js: the 資料表, 功能總覽, 主線 and 邏輯與機制 tabs. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
  // the page header already shows G.summary, so only name the scenario here
  var sc0 = (G.scenarios || [])[0];
  if (sc0) { var hd = document.createElement('p'); hd.className = 'meta'; hd.textContent = '跟著情境：' + (sc0.title || sc0.id); c.appendChild(hd); }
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
