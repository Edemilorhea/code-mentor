// The shelf's record (~/.code-mentor/shelf.db): the folders the user added, the projects and reports found in them,
// and saved versions of reports. A report being written lives in its folder (the AI edits files, code-mentor reads
// files); the database never holds a second editable copy, only versions that are not changed after they are saved.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import * as sqlite from 'node:sqlite';
import { runBuild, runCheck } from '@edemilorhea/code-mentor/api';
import { HOME, REPORTS, readJson, reportId } from './home.mjs';

export const DB_FILE = path.join(HOME, 'shelf.db');
// Node 22 only has DatabaseSync; later versions renamed it Database and keep the old name as deprecated (DEP0210)
const Database = sqlite.Database ?? sqlite.DatabaseSync;
const SKIP = new Set(['node_modules', '.git', 'bin', 'obj', 'dist', 'build']);
const MAX_ENTRIES = 500;    // children looked at per folder while scanning
export const KEEP_AUTO = 20; // automatic versions kept per report; final, labelled and manual ones are never pruned
export const STABLE_MS = 120000; // content unchanged this long = the writer has stopped; only then an automatic version
const DOCS = path.join('.code-mentor', 'output', 'docs');
const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const gz = (s) => zlib.gzipSync(s);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

const SCHEMA = `
CREATE TABLE folders(id INTEGER PRIMARY KEY, path TEXT NOT NULL, path_key TEXT NOT NULL UNIQUE,
  depth INTEGER NOT NULL DEFAULT 2, added_at INTEGER NOT NULL, added_by TEXT NOT NULL);
CREATE TABLE projects(id INTEGER PRIMARY KEY, root TEXT NOT NULL, root_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL, missing_since INTEGER);
CREATE TABLE reports(id TEXT PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id), dir TEXT NOT NULL,
  title TEXT, scope TEXT, depth TEXT, source TEXT, stamp TEXT, guide_mtime INTEGER, diff_mtime INTEGER,
  updated_at INTEGER, opened_at INTEGER, missing_since INTEGER,
  content_hash TEXT, stable_since INTEGER, checked_hash TEXT, check_ok INTEGER);
CREATE TABLE versions(id INTEGER PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  no INTEGER NOT NULL, created_at INTEGER NOT NULL, "trigger" TEXT NOT NULL, content_hash TEXT NOT NULL,
  checked INTEGER NOT NULL, final INTEGER NOT NULL DEFAULT 0, label TEXT,
  guide BLOB NOT NULL, diff BLOB NOT NULL, stations BLOB NOT NULL, html BLOB NOT NULL, bytes INTEGER NOT NULL,
  UNIQUE(report_id, no), UNIQUE(report_id, content_hash));
CREATE UNIQUE INDEX one_final ON versions(report_id) WHERE final = 1;
CREATE TABLE version_files(version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  path TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(version_id, path));`;

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// A report's inputs, in a fixed order: what a version holds and what its content hash covers.
function inputs(dir) {
  const list = (sub) => { try { return fs.readdirSync(path.join(dir, sub)).sort().map((f) => `${sub}/${f}`); } catch { return []; } };
  return ['guide.json', 'diff.json', ...list('stations').filter((f) => f.endsWith('.json')), ...list('diagrams')]
    .filter((f) => isFile(path.join(dir, f)));
}
// cheap: sizes and times only. A different stamp means the files must be read again.
function stampOf(dir) {
  return crypto.createHash('sha1').update(inputs(dir).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return `${f}:${st.size}:${Math.trunc(st.mtimeMs)}`;
  }).join('\n')).digest('hex');
}
function snapshot(dir) {
  const files = inputs(dir).map((f) => ({ path: f, data: fs.readFileSync(path.join(dir, f)) }));
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(`${f.path}\0${f.data.length}\0`).update(f.data);
  return { hash: hash.digest('hex').slice(0, 32), files };
}
// what a card shows, read from the report's own files
function meta(dir) {
  const guide = JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));
  const diff = JSON.parse(fs.readFileSync(path.join(dir, 'diff.json'), 'utf8'));
  const src = diff.source || {};
  const source = src.mode === 'module' ? (src.paths || []).join(', ') : src.mr ? `!${src.mr.iid ?? src.mr}` : src.head || diff.branch || '';
  return { title: String(guide.title || path.basename(dir)), scope: src.mode === 'module' ? '模組' : 'Diff', depth: String(guide.depth || ''), source: String(source) };
}

export function openLibrary(file = DB_FILE, opts = {}) {
  const now = opts.now || Date.now;
  // the check and build of code-mentor; the selftest replaces them to test the save rules without a real report
  const check = opts.check || ((root, dir) => runCheck(root, dir).ok);
  const build = opts.build || ((root, dir, finished) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-shelf-v-'));
    try {
      const r = runBuild({ dir, out: tmp, draft: !finished, force: true }, root);
      if (!r.ok) throw new Error(r.text);
      return fs.readFileSync(path.join(tmp, 'index.html'));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)');
  const q = (sql) => db.prepare(sql);
  let lastScan = 0, truncated = [];

  // schema_version: each step upgrades one version, in order, keeping the data
  const version = Number(q("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value || 0);
  if (version < 1) {
    tx(db, () => {
      db.exec(SCHEMA);
      q("INSERT INTO meta(key, value) VALUES ('schema_version', '1')").run();
      // the reports opened before the database existed: their projects become folders (depth 0)
      for (const dir of readJson(REPORTS, [])) {
        const root = path.resolve(String(dir), '../../../..');
        if (isDir(root)) q("INSERT INTO folders(path, path_key, depth, added_at, added_by) VALUES (?, ?, 0, ?, 'import') ON CONFLICT(path_key) DO NOTHING").run(root, key(root), now());
      }
    });
    if (fs.existsSync(REPORTS)) fs.renameSync(REPORTS, `${REPORTS}.imported`); // kept, so it can be restored by hand
  }

  const folders = () => q('SELECT * FROM folders ORDER BY id').all();
  // is this project already found by a folder the user added (within that folder's depth)?
  function covered(root) {
    return folders().some((f) => {
      const rel = path.relative(f.path, root);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
      return (rel ? rel.split(path.sep).length : 0) <= f.depth;
    });
  }

  function addFolder(p, by = 'home', depth = 2) {
    const abs = path.resolve(String(p || '').trim());
    if (!String(p || '').trim() || !path.isAbsolute(String(p).trim())) throw new Error('請貼上完整的資料夾路徑，例如 E:/Project/Worktree');
    if (!isDir(abs)) throw new Error(`找不到這個資料夾：${abs}`);
    const d = Number(depth);
    if (!Number.isInteger(d) || d < 0 || d > 4) throw new Error('掃描深度要是 0 到 4');
    q('INSERT INTO folders(path, path_key, depth, added_at, added_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(path_key) DO NOTHING').run(abs, key(abs), d, now(), by);
    const f = q('SELECT * FROM folders WHERE path_key = ?').get(key(abs));
    // folders added for the user (by `open` or the import) are dropped once a folder the user added covers them
    if (by === 'home') {
      for (const o of folders()) {
        const rel = path.relative(f.path, o.path);
        if (o.id !== f.id && o.added_by !== 'home' && rel && !rel.startsWith('..') && !path.isAbsolute(rel) && rel.split(path.sep).length + o.depth <= f.depth) {
          q('UPDATE projects SET folder_id = ? WHERE folder_id = ?').run(f.id, o.id);
          q('DELETE FROM folders WHERE id = ?').run(o.id);
        }
      }
    }
    return f;
  }
  function setDepth(id, depth) {
    const d = Number(depth);
    if (!Number.isInteger(d) || d < 0 || d > 4) throw new Error('掃描深度要是 0 到 4');
    if (!q('UPDATE folders SET depth = ? WHERE id = ?').run(d, Number(id)).changes) throw Object.assign(new Error('沒有這個資料夾'), { status: 404 });
  }
  // Only the shelf's rows go; no file is touched. A report with saved versions stays (its versions are the only copy
  // that survives the folder), every other report and project found only through this folder is forgotten.
  function removeFolder(id) {
    tx(db, () => {
      if (!q('DELETE FROM folders WHERE id = ?').run(Number(id)).changes) throw Object.assign(new Error('沒有這個資料夾'), { status: 404 });
      q('DELETE FROM reports WHERE project_id IN (SELECT id FROM projects WHERE folder_id IS NULL) AND id NOT IN (SELECT report_id FROM versions)').run();
      q('DELETE FROM projects WHERE folder_id IS NULL AND id NOT IN (SELECT project_id FROM reports)').run();
    });
    scan(true);
  }

  // Walk every added folder: a folder holding .code-mentor/output/docs is a project, its docs/<name>/ folders with
  // guide.json and diff.json are reports. Reports whose files did not change are not read (stamp = sizes and times).
  function scan(force = false) {
    if (!force && now() - lastScan < 10000) return;
    const t = now(), seenP = new Set(), seenR = new Set();
    truncated = [];
    tx(db, () => {
      const walk = (dir, left, fid) => {
        if (isDir(path.join(dir, DOCS))) project(dir, fid);
        if (left <= 0) return;
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        if (entries.length > MAX_ENTRIES) { truncated.push(dir); entries = entries.slice(0, MAX_ENTRIES); }
        for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) walk(path.join(dir, e.name), left - 1, fid);
      };
      const project = (root, fid) => {
        let p = q('SELECT * FROM projects WHERE root_key = ?').get(key(root));
        if (!p) p = q('INSERT INTO projects(root, root_key, name, folder_id) VALUES (?, ?, ?, ?) RETURNING *').get(root, key(root), path.basename(root), fid);
        else q('UPDATE projects SET missing_since = NULL, folder_id = COALESCE(folder_id, ?) WHERE id = ?').run(fid, p.id);
        if (seenP.has(p.id)) return;
        seenP.add(p.id);
        let names = [];
        try { names = fs.readdirSync(path.join(root, DOCS)); } catch { /* unreadable: its reports show as missing */ }
        for (const name of names) {
          const dir = path.join(root, DOCS, name);
          if (/^[\w.-]+$/.test(name) && isFile(path.join(dir, 'guide.json')) && isFile(path.join(dir, 'diff.json'))) report(p.id, dir);
        }
      };
      const report = (projectId, dir) => {
        const id = reportId(dir), row = q('SELECT * FROM reports WHERE id = ?').get(id);
        seenR.add(id);
        let stamp;
        try { stamp = stampOf(dir); } catch { return; }
        if (row && row.stamp === stamp) {
          q('UPDATE reports SET missing_since = NULL, project_id = ?, dir = ? WHERE id = ?').run(projectId, dir, id);
          return;
        }
        let m, snap;
        try { m = meta(dir); snap = snapshot(dir); } catch { m = { title: path.basename(dir), scope: '', depth: '', source: '' }; snap = null; } // broken JSON while being written: listed, not saved
        const gm = Math.trunc(fs.statSync(path.join(dir, 'guide.json')).mtimeMs), dm = Math.trunc(fs.statSync(path.join(dir, 'diff.json')).mtimeMs);
        const hash = snap?.hash ?? null, stable = row && row.content_hash === hash ? row.stable_since : t;
        q(`INSERT INTO reports(id, project_id, dir, title, scope, depth, source, stamp, guide_mtime, diff_mtime, updated_at, content_hash, stable_since)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, dir = excluded.dir, title = excluded.title, scope = excluded.scope,
             depth = excluded.depth, source = excluded.source, stamp = excluded.stamp, guide_mtime = excluded.guide_mtime,
             diff_mtime = excluded.diff_mtime, updated_at = excluded.updated_at, content_hash = excluded.content_hash,
             stable_since = excluded.stable_since, missing_since = NULL`)
          .run(id, projectId, dir, m.title, m.scope, m.depth, m.source, stamp, gm, dm, Math.max(gm, dm), hash, stable);
      };
      for (const f of folders()) walk(f.path, f.depth, f.id);
      for (const p of q('SELECT id FROM projects WHERE missing_since IS NULL').all()) if (!seenP.has(p.id)) q('UPDATE projects SET missing_since = ? WHERE id = ?').run(t, p.id);
      for (const r of q('SELECT id FROM reports WHERE missing_since IS NULL').all()) if (!seenR.has(r.id)) q('UPDATE reports SET missing_since = ? WHERE id = ?').run(t, r.id);
    });
    lastScan = t;
    autoSave();
  }

  // An automatic version: the content is new, code-mentor's check passes (every station written, every file covered),
  // and nothing changed for STABLE_MS. check runs once per content, not on every scan.
  function autoSave() {
    const due = q(`SELECT r.*, p.root FROM reports r JOIN projects p ON p.id = r.project_id
      WHERE r.missing_since IS NULL AND r.content_hash IS NOT NULL AND r.stable_since <= ?
        AND NOT EXISTS (SELECT 1 FROM versions v WHERE v.report_id = r.id AND v.content_hash = r.content_hash)`).all(now() - STABLE_MS);
    for (const r of due) {
      if (r.checked_hash !== r.content_hash) {
        let ok = false;
        try { ok = !!check(r.root, r.dir); } catch { /* unreadable report: not finished */ }
        q('UPDATE reports SET checked_hash = ?, check_ok = ? WHERE id = ?').run(r.content_hash, ok ? 1 : 0, r.id);
        r.check_ok = ok ? 1 : 0;
      }
      if (r.check_ok) {
        try { saveVersion(r.id, 'auto'); } catch (e) { console.error(`自動保存 ${r.dir} 失敗：${e.message}`); }
      }
    }
  }

  // One version = the report's inputs and its page at this moment, written in one transaction (all rows or none).
  function saveVersion(id, trigger = 'manual') {
    const r = q('SELECT r.*, p.root FROM reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?').get(id);
    if (!r) throw Object.assign(new Error('書架上沒有這份報告'), { status: 404 });
    if (!isDir(r.dir)) throw Object.assign(new Error(`找不到報告資料夾：${r.dir}`), { status: 409 });
    const snap = snapshot(r.dir);
    const same = q('SELECT no FROM versions WHERE report_id = ? AND content_hash = ?').get(id, snap.hash);
    if (same) return { no: same.no, duplicate: true };
    let finished = false;
    try { finished = !!check(r.root, r.dir); } catch { /* broken report: saved as a draft */ }
    const html = build(r.root, r.dir, finished);
    const byPath = new Map(snap.files.map((f) => [f.path, f.data]));
    const stations = {};
    for (const [p, data] of byPath) if (p.startsWith('stations/')) stations[path.basename(p, '.json')] = JSON.parse(data.toString('utf8'));
    const extra = snap.files.filter((f) => f.path.startsWith('diagrams/'));
    const parts = [gz(byPath.get('guide.json')), gz(byPath.get('diff.json')), gz(Buffer.from(JSON.stringify(stations))), gz(html)];
    const bytes = parts.reduce((n, b) => n + b.length, 0) + extra.reduce((n, f) => n + f.data.length, 0);
    return tx(db, () => {
      const no = (q('SELECT MAX(no) AS n FROM versions WHERE report_id = ?').get(id).n || 0) + 1;
      const v = q(`INSERT INTO versions(report_id, no, created_at, "trigger", content_hash, checked, guide, diff, stations, html, bytes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).get(id, no, now(), trigger, snap.hash, finished ? 1 : 0, ...parts, bytes);
      const add = q('INSERT INTO version_files(version_id, path, data) VALUES (?, ?, ?)');
      for (const f of extra) add.run(v.id, f.path, f.data);
      q(`DELETE FROM versions WHERE id IN (SELECT id FROM versions WHERE report_id = ? AND "trigger" = 'auto' AND final = 0 AND label IS NULL
         ORDER BY no DESC LIMIT -1 OFFSET ${KEEP_AUTO})`).run(id);
      return { no, duplicate: false, checked: finished };
    });
  }

  const versionRow = (id, no) => {
    const v = q('SELECT * FROM versions WHERE report_id = ? AND no = ?').get(id, Number(no));
    if (!v) throw Object.assign(new Error('沒有這個版本'), { status: 404 });
    return v;
  };
  // Only the final mark and the label change after a version is saved; its content never does.
  function updateVersion(id, no, change) {
    const v = versionRow(id, no);
    tx(db, () => {
      if (change.final === true) {
        q('UPDATE versions SET final = 0 WHERE report_id = ? AND final = 1').run(id);
        q('UPDATE versions SET final = 1 WHERE id = ?').run(v.id);
      } else if (change.final === false) q('UPDATE versions SET final = 0 WHERE id = ?').run(v.id);
      if (change.label !== undefined) {
        const label = String(change.label ?? '').trim().slice(0, 80) || null;
        q('UPDATE versions SET label = ? WHERE id = ?').run(label, v.id);
      }
    });
  }
  function deleteVersion(id, no) {
    const v = versionRow(id, no);
    if (v.final) throw Object.assign(new Error('完成版不能刪除，請先取消完成版'), { status: 409 });
    q('DELETE FROM versions WHERE id = ?').run(v.id);
  }
  function versions(id) {
    return q('SELECT no, created_at, "trigger", checked, final, label, bytes FROM versions WHERE report_id = ? ORDER BY no DESC').all(id);
  }
  // the version shown when the folder is gone: the final one, otherwise the newest
  function fallback(id) {
    return q('SELECT no FROM versions WHERE report_id = ? ORDER BY final DESC, no DESC LIMIT 1').get(id)?.no ?? null;
  }
  function versionPage(id, no) {
    const v = versionRow(id, no);
    return { no: v.no, created_at: v.created_at, final: !!v.final, label: v.label, checked: !!v.checked, html: zlib.gunzipSync(v.html).toString('utf8') };
  }
  function versionFile(id, no, p) {
    const v = versionRow(id, no);
    return q('SELECT data FROM version_files WHERE version_id = ? AND path = ?').get(v.id, p)?.data ?? null;
  }

  function list() {
    const reports = q(`SELECT r.id, r.project_id, r.dir, r.title, r.scope, r.depth, r.source, r.updated_at, r.opened_at, r.missing_since,
        (SELECT COUNT(*) FROM versions v WHERE v.report_id = r.id) AS versions,
        (SELECT no FROM versions v WHERE v.report_id = r.id AND v.final = 1) AS final_no,
        (SELECT label FROM versions v WHERE v.report_id = r.id AND v.final = 1) AS final_label
      FROM reports r ORDER BY COALESCE(r.opened_at, r.updated_at) DESC`).all();
    for (const r of reports) {
      r.exists = isDir(r.dir);
      try { r.questions = fs.readFileSync(path.join(r.dir, 'qa', 'questions.jsonl'), 'utf8').split('\n').filter(Boolean).length; } catch { r.questions = 0; }
    }
    return { folders: folders(), projects: q('SELECT * FROM projects ORDER BY name').all(), reports, scannedAt: lastScan, truncated };
  }

  return {
    db, addFolder, setDepth, removeFolder, scan, saveVersion, updateVersion, deleteVersion, versions, fallback, versionPage, versionFile, list, covered,
    report: (id) => q('SELECT r.*, p.root FROM reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?').get(id),
    opened: (id) => q('UPDATE reports SET opened_at = ? WHERE id = ?').run(now(), id),
    close: () => db.close(),
  };
}
