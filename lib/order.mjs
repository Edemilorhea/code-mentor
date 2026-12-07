// 閱讀順序 (guide.readingOrders): one reading order lists only the spines. The features, scenarios and
// stations follow from it, so the three lists can never disagree. Items keep their own id and number;
// only the order of display changes. The browser inlines these functions (lib/build-html.mjs), so
// guide.md, the page and the selftest share one implementation.

// Reorder items by key. An item whose key is Infinity (no spine) keeps its own index; the others fill
// the remaining slots in key order, ties in their original order.
export function orderPlace(items, key) {
  var ks = items.map(key);
  var movable = items.map(function (x, i) { return i; }).filter(function (i) { return ks[i] !== Infinity; })
    .sort(function (a, b) { return ks[a] - ks[b] || a - b; });
  var k = 0;
  return items.map(function (x, i) { return ks[i] === Infinity ? x : items[movable[k++]]; });
}

// guide + order id -> { id, spines: [{s, n}], feats: [{f, n}], scens: [{sc, stations}] }.
// n is the original number (1-based). An unknown id falls back to the default order, then to the first one;
// without readingOrders everything stays in the written order.
export function orderedGuide(g, id) {
  var ros = Array.isArray(g.readingOrders) ? g.readingOrders : [];
  var ro = ros.filter(function (o) { return o.id === id; })[0] || ros.filter(function (o) { return o.default; })[0] || ros[0] || null;
  var spines = (g.spines || []).map(function (s, i) { return { s: s, n: i + 1 }; });
  var feats = (g.features || []).map(function (f, i) { return { f: f, n: i + 1 }; });
  var scens = (g.scenarios || []).map(function (sc) { return { sc: sc, stations: (sc.stations || []).slice() }; });
  if (!ro || !Array.isArray(ro.spines)) return { id: ro ? ro.id : null, spines: spines, feats: feats, scens: scens };
  var rank = {};
  ro.spines.forEach(function (id, i) { if (!(id in rank)) rank[id] = i; });
  var rk = function (id) { return id in rank ? rank[id] : Infinity; };
  var parent = {}, shared = {};
  scens.forEach(function (x) { x.stations.forEach(function (s) { parent[s.id] = s.parent || null; if (s.shared === true) shared[s.id] = 1; }); });
  // a main station ranks by the first spine that steps on it or on one of its sub-stations. Steps on a shared
  // station do not count: every spine passes through it, so it would pull its main station to the front.
  var st = {};
  (g.spines || []).forEach(function (s) {
    (s.steps || []).forEach(function (step) {
      if (!step.station) return;
      var m = parent[step.station] || step.station;
      if (shared[step.station] || shared[m]) return;
      st[m] = Math.min(st[m] === undefined ? Infinity : st[m], rk(s.id));
    });
  });
  var sr = function (id) { return st[id] === undefined ? Infinity : st[id]; };
  scens.forEach(function (x) {
    var mains = orderPlace(x.stations.filter(function (s) { return !s.parent; }), function (s) { return sr(s.id); });
    var ids = {}; mains.forEach(function (m) { ids[m.id] = 1; });
    var out = [];
    mains.forEach(function (m) { out.push(m); x.stations.forEach(function (s) { if (s.parent === m.id) out.push(s); }); });
    x.stations.forEach(function (s) { if (s.parent && !ids[s.parent]) out.push(s); }); // a sub-station whose parent is missing stays at the end
    x.stations = out;
  });
  scens = orderPlace(scens, function (x) { return x.stations.reduce(function (a, s) { return s.parent ? a : Math.min(a, sr(s.id)); }, Infinity); });
  var fsp = function (f) { return Array.isArray(f.spines) ? f.spines : f.spine != null && f.spine !== '' ? [f.spine] : []; };
  feats = orderPlace(feats, function (x) { return fsp(x.f).reduce(function (a, id) { return Math.min(a, rk(id)); }, Infinity); });
  spines = orderPlace(spines, function (x) { return rk(x.s.id); });
  return { id: ro.id, spines: spines, feats: feats, scens: scens };
}
