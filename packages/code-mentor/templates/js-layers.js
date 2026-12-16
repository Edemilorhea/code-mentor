// [part] js-layers.js: file kinds (前端／後端／資料模型／其他) and the layer views built on them. Joined into the page script in JS_PARTS order (lib/build-html.mjs); all parts share one global scope.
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
