import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderSvg, renderEr } from './svg.mjs';
import { withCards } from './efmigration.mjs';
import { pairRows, markFormat } from './sbs.mjs';
import { orderPlace, orderedGuide } from './order.mjs';
import { DEPTH_INFO } from './prompt-help.mjs';
import { resolveTables, erInput, groupTables, markChanges, reasonsFor } from './efsnapshot.mjs';

const T = (n) => fs.readFileSync(fileURLToPath(new URL('../templates/' + n, import.meta.url)), 'utf8');
// The page script and style are written as parts, one per area of the page, and joined here in this order.
// The script parts share one global scope: a part may call a function of a later part, but code that runs while the
// page loads (top-level statements) can only use what an earlier part has already defined, so the order matters.
const JS_PARTS = ['js-highlight.js', 'js-diff.js', 'js-toolbar.js', 'js-page.js', 'js-stations.js', 'js-tabs.js', 'js-layers.js', 'js-reader.js', 'js-files.js', 'js-router.js'];
const CSS_PARTS = ['css-base.css', 'css-shell.css', 'css-reader.css', 'css-cards.css', 'css-diff.css', 'css-views.css'];

export function buildHtml(diff, guide, opts = {}) {
  const g = JSON.parse(JSON.stringify(guide));
  g.workDir = opts.workDir || ''; // work folder of this report, copied by the 看不懂 button
  g.draft = opts.draft || 0; // build --draft: number of unwritten stations, shown as a banner by head()
  for (const s of g.spines || []) s.svg = s.diagram?.nodes?.length ? renderSvg(s.diagram, s.title || s.id) : '';
  for (const m of g.mechanisms || []) m.svg = m.diagram?.nodes?.length ? renderSvg(m.diagram, m.title || m.id) : '';
  const schemas = withCards(diff.files.filter((f) => f.schema).flatMap((f) => f.schema.tables));
  g.erSvg = schemas.length ? renderEr(schemas) : '';
  // each migration table carries its reasons from schemaChanges (matched by table)
  g.erTables = schemas.map((t) => ({ ...t, reasons: reasonsFor(guide, t.name).map((x) => ({ why: x.why || '', ifMissing: x.ifMissing || '' })) }));
  // one ER diagram per database, so same-named tables in two databases never share a box; new tables and columns marked
  const groups = groupTables(markChanges(resolveTables(guide, opts.root).tables, diff));
  g.dbTables = groups.flatMap((x) => x.tables);
  g.dbGroups = groups.map((x) => ({ database: x.database, ids: x.tables.map((t) => t.id), svg: renderEr(erInput(x.tables), x.database || '這個功能用到的資料表') }));
  g.depthInfo = DEPTH_INFO; // single definition in prompt-help.mjs, read by head() for the depth badge
  // Embed as JSON; escape < so </script> can never terminate the block.
  const data = JSON.stringify({ diff, guide: g }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const title = String(g.title || 'Code Mentor').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // pairRows and markFormat are pure functions from lib/sbs.mjs, inlined so the page and the selftest share one implementation.
  // orderPlace and orderedGuide (lib/order.mjs) as well: guide.md and the page derive the reading order the same way.
  const js = `${pairRows.toString()}\n${markFormat.toString()}\n${orderPlace.toString()}\n${orderedGuide.toString()}\n` + JS_PARTS.map(T).join('\n');
  const script = js.replace(/<\/script/gi, '<\\/script');
  // one pass over the template only: a diff of report.html itself contains these markers inside `data`
  const parts = { __TITLE__: title, __TABS__: tabsHtml(g), '/*__CSS__*/': CSS_PARTS.map(T).join(''), __DATA__: data, '/*__JS__*/': script };
  return T('report.html').replace(/__TITLE__|__TABS__|\/\*__CSS__\*\/|__DATA__|\/\*__JS__\*\//g, (m) => parts[m]);
}

// A page built earlier, shown with the current viewer: its title, tabs and data (diff + guide with every field the
// build derived, e.g. tables read from the repo) are kept as they are, only the style and the script are today's.
// Used for saved versions, whose repo may be gone. Returns null when the page is not a report page.
export function rewrapHtml(html) {
  const pick = (re) => { const m = re.exec(html); return m ? m[1] : null; };
  const title = pick(/<title>([\s\S]*?)<\/title>/), tabs = pick(/<template id="tabs">([\s\S]*?)<\/template>/);
  const data = pick(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  if (title == null || tabs == null || data == null) return null;
  const js = `${pairRows.toString()}\n${markFormat.toString()}\n${orderPlace.toString()}\n${orderedGuide.toString()}\n` + JS_PARTS.map(T).join('\n');
  const parts = { __TITLE__: title, __TABS__: tabs, '/*__CSS__*/': CSS_PARTS.map(T).join(''), __DATA__: data, '/*__JS__*/': js.replace(/<\/script/gi, '<\\/script') };
  return T('report.html').replace(/__TITLE__|__TABS__|\/\*__CSS__\*\/|__DATA__|\/\*__JS__\*\//g, (m) => parts[m]);
}

// The tabs that have content, in reading order (rules → data flow → logic → code); 依情境 and 依檔案 always show.
// The page reads this list from #tabs.
export function tabsHtml(g) {
  const tabs = [
    [(g.features || []).length + (g.rules || []).length + (g.schemaChanges || []).length, 'overview', '功能總覽'], [(g.spines || []).length, 'spine', '主線'],
    [(g.dbTables || []).length || g.erSvg, 'tables', '資料表'], [(g.logic || []).length || (g.mechanisms || []).length, 'logic', '邏輯與機制'],
    [1, 'scenario', '依情境'], [1, 'files', '依檔案'],
  ];
  return tabs.filter((t) => t[0]).map((t) => `<a href="#${t[1]}" data-t="${t[1]}">${t[2]}</a>`).join('');
}
