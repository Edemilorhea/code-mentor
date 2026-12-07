// EF Core *ModelSnapshot.cs reader, and the resolver that merges guide.tables with it.
// Regex based like efmigration.mjs, not a C# parser.
import fs from 'node:fs';
import path from 'node:path';

// Index after the bracket that closes the one at src[i]; skips "…" strings.
function close(src, i, open, shut) {
  let d = 0, inStr = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) d++;
    else if (c === shut && --d === 0) return k + 1;
  }
  return src.length;
}

// Index of the ';' ending the statement that starts at src[i]; skips strings and brackets.
function stmtEnd(src, i) {
  let d = 0, inStr = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '(' || c === '{') d++;
    else if (c === ')' || c === '}') d--;
    else if (c === ';' && d <= 0) return k;
  }
  return src.length;
}

const strs = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
const unesc = (s) => s.replace(/\\r\\n|\\n/g, ' ').replace(/\\(.)/g, '$1');
const REF_TYPES = /^(string|byte\[\])$/;
const short = (full) => full.slice(full.lastIndexOf('.') + 1);

// Relationship of a FK, read from the snapshot (HasOne…WithOne/WithMany) or a migration (unique index on the FK column).
// 'N:1': many rows of the FK table point at one row of toTable; '1:1': at most one.
export const CARD_TXT = { 'N:1': '多對一', '1:1': '一對一' };
// A many-to-many link table: its primary key is exactly two FK columns, both many-to-one, to two different tables.
// Only this strict shape counts; a table that merely has two FKs (an order with a customer and a store) is not one.
export function junctionOf(pks, fks) {
  if (!pks || pks.length !== 2) return null;
  const f = pks.map((k) => (fks || []).find((x) => x.column === k));
  return f.every((x) => x && x.card !== '1:1') && f[0].toTable !== f[1].toTable ? [f[0].toTable, f[1].toTable] : null;
}

// Map<entity short name and full name, { entity, table, columns, keys, fks, junction }>
export function parseSnapshot(text) {
  const blocks = new Map(); // full entity name -> { bodies: [] }
  const re = /modelBuilder\s*\.\s*Entity\s*\(\s*"([^"]+)"\s*,\s*(\w+)\s*=>\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = re.lastIndex - 1, end = close(text, open, '{', '}');
    const b = blocks.get(m[1]) || blocks.set(m[1], []).get(m[1]);
    b.push({ v: m[2], body: text.slice(open + 1, end - 1) });
    re.lastIndex = end;
  }
  const ents = new Map();
  for (const [full, bodies] of blocks) {
    const e = { entity: full, table: '', columns: [], keys: [], fks: [], base: '', rels: [] };
    for (const { v, body } of bodies) {
      const V = v.replace(/\$/g, '\\$');
      const pr = new RegExp(`(?<![\\w.])${V}\\.Property<([^>]+)>\\(\\s*"([^"]+)"\\s*\\)`, 'g');
      let p;
      while ((p = pr.exec(body))) {
        const end = stmtEnd(body, p.index), chain = body.slice(pr.lastIndex, end);
        pr.lastIndex = Math.max(pr.lastIndex, end);
        if (e.columns.some((c) => c.prop === p[2])) continue; // UseIdentityColumn(b.Property<…>("X")) repeats a property
        const T = p[1].trim();
        const required = /\.IsRequired\(\s*(true)?\s*\)/.test(chain);
        const ml = /\.HasMaxLength\(\s*(\d+)\s*\)/.exec(chain);
        e.columns.push({
          name: /\.HasColumnName\(\s*"([^"]+)"/.exec(chain)?.[1] || p[2],
          prop: p[2],
          type: /\.HasColumnType\(\s*"([^"]+)"/.exec(chain)?.[1] || T,
          nullable: REF_TYPES.test(T) ? !required : T.endsWith('?'),
          maxLength: ml ? +ml[1] : null,
          comment: unesc(/\.HasComment\(\s*"((?:[^"\\]|\\.)*)"/.exec(chain)?.[1] || ''),
          key: '',
        });
      }
      const at = (name) => new RegExp(`(?<![\\w.])${V}\\.${name}\\(`, 'g');
      for (const k of body.matchAll(at('HasKey'))) {
        const o = k.index + k[0].length - 1;
        e.keys = strs(body.slice(o, close(body, o, '(', ')')));
      }
      const tt = new RegExp(`(?<![\\w.])${V}\\.To(?:Table|View)\\(\\s*"([^"]+)"`).exec(body);
      if (tt) e.table = tt[1];
      const bt = new RegExp(`(?<![\\w.])${V}\\.HasBaseType\\(\\s*"([^"]+)"`).exec(body);
      if (bt) e.base = bt[1];
      for (const h of body.matchAll(at('HasOne'))) {
        const end = stmtEnd(body, h.index), stmt = body.slice(h.index, end);
        const to = /HasOne\(\s*"([^"]+)"/.exec(stmt)?.[1];
        const fk = /\.HasForeignKey\(([^)]*)\)/.exec(stmt);
        // one-to-one: HasForeignKey("Dependent.Entity", "Col") names the dependent type first
        // card: WithOne = 1:1, WithMany = N:1 (many rows of this table per row of `to`); neither = unknown
        const card = /\.WithOne\(/.test(stmt) ? '1:1' : /\.WithMany\(/.test(stmt) ? 'N:1' : '';
        if (to && fk) e.rels.push({ to, card, props: strs(fk[1]).filter((s) => !s.includes('.')) });
      }
    }
    ents.set(full, e);
  }
  // table names: explicit ToTable, else the base type's table (TPH), else the short entity name
  const tableOf = (full, seen = new Set()) => {
    const e = ents.get(full);
    if (!e) return short(full);
    if (e.table) return e.table;
    if (e.base && !seen.has(full)) { seen.add(full); return tableOf(e.base, seen); }
    return short(full);
  };
  const out = new Map();
  for (const [full, e] of ents) {
    e.table = tableOf(full);
    const col = (prop) => e.columns.find((c) => c.prop === prop);
    for (const k of e.keys) { const c = col(k); if (c) c.key = 'PK'; }
    for (const r of e.rels) {
      const toTable = tableOf(r.to);
      for (const pp of r.props) {
        const c = col(pp);
        const name = c ? c.name : pp;
        if (!e.fks.some((f) => f.column === name && f.toTable === toTable)) e.fks.push({ column: name, toTable, card: r.card });
        if (c) c.key = (c.key ? c.key + '、' : '') + `FK → ${toTable}${CARD_TXT[r.card] ? `（${CARD_TXT[r.card]}）` : ''}`;
      }
    }
    const keys = e.keys.map((k) => col(k)?.name || k);
    const v = { entity: full, table: e.table, columns: e.columns, keys, fks: e.fks, junction: junctionOf(keys, e.fks) };
    out.set(full, v);
    if (!out.has(short(full))) out.set(short(full), v);
  }
  return out;
}

export const ACCESS = ['讀取', '寫入', '讀寫'];

// guide.tables merged with their snapshots. root: project root for from.snapshot / evidence; without it file checks are skipped
// and a from-table falls back to the guide's own columns.
export function resolveTables(guide, root) {
  const tables = [], errors = [], cache = new Map();
  const load = (rel) => {
    const abs = path.resolve(root, rel);
    if (!cache.has(abs)) cache.set(abs, fs.existsSync(abs) ? parseSnapshot(fs.readFileSync(abs, 'utf8')) : null);
    return cache.get(abs);
  };
  const low = (s) => String(s ?? '').toLowerCase();
  const fkOf = (key) => /FK\s*→\s*([^\s（(、]+)/.exec(String(key || ''))?.[1];
  (Array.isArray(guide.tables) ? guide.tables : []).forEach((t, i) => {
    const L = `資料表 ${t.id ?? '#' + (i + 1)}`;
    const gcols = Array.isArray(t.columns) ? t.columns : [];
    const own = () => {
      const columns = gcols.map((c) => ({ ...c, used: true }));
      return { columns, fks: columns.filter((c) => fkOf(c.key)).map((c) => ({ column: c.name, toTable: fkOf(c.key) })) };
    };
    let r = null;
    if (t.from && root) {
      const snap = String(t.from.snapshot || '');
      const ents = snap ? load(snap) : null;
      const want = t.from.entity || t.entity;
      const e = ents && want ? ents.get(want) || ents.get(short(String(want))) : null;
      if (!snap || !ents) errors.push(`${L}: from.snapshot "${snap}" 檔案不存在`);
      else if (!e) errors.push(`${L}: ${snap} 裡找不到 entity "${want}"`);
      else {
        const columns = e.columns.map((c) => ({ ...c }));
        for (const gc of gcols) {
          const c = columns.find((x) => low(x.name) === low(gc.name) || low(x.prop) === low(gc.name));
          if (!c) { errors.push(`${L}: 欄位 "${gc.name}" 不在 ${e.entity} 的 snapshot 裡`); continue; }
          for (const k of ['meaning', 'source', 'values', 'rule']) if (gc[k] !== undefined) c[k] = gc[k];
          c.used = true;
        }
        r = { table: e.table, entityFull: e.entity, columns, fks: e.fks, junction: e.junction };
      }
    }
    if (!r) {
      if (!t.from && root) {
        for (const p of Array.isArray(t.evidence) ? t.evidence : []) if (!fs.existsSync(path.resolve(root, String(p)))) errors.push(`${L}: evidence "${p}" 檔案不存在`);
      }
      r = { table: t.name || t.entity || '', ...own() };
    }
    tables.push({ ...t, ...r, total: r.columns.length });
  });
  return { tables, errors };
}

// Marks what this diff's migrations do to each resolved table: t.change 'added' (new table) or 'modified',
// c.change 'added' (AddColumn / new table) or 'modified' (AlterColumn). A migration counts for a table only when
// it sits in the folder of the table's from.snapshot, so same-named tables in two databases are not both marked;
// a table without from falls back to the name alone.
export function markChanges(tables, diff) {
  const low = (s) => String(s ?? '').toLowerCase();
  const dirOf = (p) => low(String(p).replace(/\\/g, '/').replace(/\/[^/]*$/, ''));
  const migs = (diff.files || []).filter((f) => f.schema).map((f) => ({ dir: dirOf(f.path), tables: f.schema.tables }));
  for (const t of tables) {
    const name = low(t.table || t.name), snap = t.from?.snapshot ? dirOf(t.from.snapshot) : null;
    const hits = migs.filter((m) => !snap || m.dir === snap || m.dir.endsWith('/' + snap) || snap.endsWith('/' + m.dir)).flatMap((m) => m.tables).filter((x) => low(x.name) === name && x.change !== 'dropped');
    if (!hits.length) continue;
    t.change = hits.some((x) => x.change === 'added') ? 'added' : 'modified';
    for (const x of hits) for (const mc of x.columns) {
      if (mc.change !== 'added' && mc.change !== 'modified') continue;
      const c = t.columns.find((y) => low(y.name) === low(mc.name) || low(y.prop) === low(mc.name));
      if (c && c.change !== 'added') c.change = mc.change;
    }
  }
  return tables;
}

// schemaChanges entries for one migration table, matched by their table field (case-insensitive)
export function reasonsFor(guide, name) {
  const low = (s) => String(s ?? '').toLowerCase();
  return (Array.isArray(guide.schemaChanges) ? guide.schemaChanges : []).filter((x) => x.table && low(x.table) === low(name));
}

// Tables grouped by database (first-seen order; tables without one form the '' group), and inside a group
// the tables of one DbContext (db) kept next to each other, so they sit in adjacent cells of the ER grid.
export function groupTables(tables) {
  const groups = new Map();
  for (const t of tables) {
    const k = String(t.database ?? '').trim();
    (groups.get(k) || groups.set(k, []).get(k)).push(t);
  }
  return [...groups].map(([database, ts]) => {
    const order = [...new Set(ts.map((t) => String(t.db ?? '')))];
    return { database, tables: ts.map((t, i) => [t, i]).sort((a, b) => order.indexOf(String(a[0].db ?? '')) - order.indexOf(String(b[0].db ?? '')) || a[1] - b[1]).map((x) => x[0]) };
  });
}

// The ER diagram input for svg.mjs renderEr: used columns plus PK/FK columns.
export function erInput(tables) {
  return tables.map((t) => {
    const cols = t.columns.filter((c) => c.used || /PK|FK/.test(c.key || ''));
    return {
      name: t.table || t.name, change: t.change || '',
      columns: cols.map((c) => ({ name: c.name, type: c.type || '', change: c.change || '' })),
      pks: cols.filter((c) => /PK/.test(c.key || '')).map((c) => c.name),
      fks: (t.fks || []).filter((f) => cols.some((c) => c.name === f.column)),
      indexes: [],
      junction: t.junction || null,
    };
  });
}
