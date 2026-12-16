// Station files: <work folder>/stations/<station id>.json. One writer owns one file, so several writers can work at the
// same time without overwriting each other. The tool merges them into guide.json's station of the same id when it
// reads the work folder (loadWork); guide.json itself is never rewritten by the merge.
//
// A station file holds the fields of that station (situation, purpose, did, change, hunks, chain, notes, callouts, ...).
// Fields in the file replace the same fields of the station in guide.json (no deep merge). The optional `files` object
// maps a path to its files[path] entry (purpose, summary, ...); each path is merged field by field into guide.files.
import fs from 'node:fs';
import path from 'node:path';
import { remapGuide } from './delta.mjs';

export const STATIONS_DIR = 'stations';

const listFiles = (dir) => {
  const sd = path.join(dir, STATIONS_DIR);
  return fs.existsSync(sd) ? fs.readdirSync(sd).filter((n) => n.endsWith('.json')).sort().map((n) => ({ name: n, p: path.join(sd, n) })) : [];
};

// Merges the station files into `guide` (in memory). Returns the problems found, as check errors.
export function mergeStations(guide, dir) {
  const issues = [];
  const byId = new Map();
  for (const sc of guide.scenarios || []) for (const s of sc.stations || []) byId.set(s.id, s);
  for (const { name, p } of listFiles(dir)) {
    const label = `${STATIONS_DIR}/${name}`, id = name.slice(0, -5);
    let o;
    try { o = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { issues.push(`${label}: JSON 格式錯誤：${e.message}`); continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) { issues.push(`${label}: 內容必須是一個物件`); continue; }
    if (o.id !== undefined && o.id !== id) { issues.push(`${label}: 檔名的站 id 是 "${id}"，內容的 id 是 "${o.id}"`); continue; }
    const s = byId.get(id);
    if (!s) { issues.push(`${label}: guide.json 沒有站 "${id}"（檔名要和 guide.json 的站 id 相同）`); continue; }
    const { files, id: _id, ...rest } = o;
    Object.assign(s, rest);
    if (files && typeof files === 'object') {
      guide.files ||= {};
      for (const [fp, v] of Object.entries(files)) guide.files[fp] = { ...(guide.files[fp] || {}), ...v };
    }
  }
  return issues;
}

// Re-collect moved the file ids: the station files carry hunk and file references too. Returns how many values changed.
export function remapStations(dir, map) {
  let n = 0;
  for (const { p } of listFiles(dir)) {
    try {
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      const k = remapGuide(o, map);
      if (k) { fs.writeFileSync(p, JSON.stringify(o, null, 2) + '\n'); n += k; }
    } catch { /* unreadable file: check reports it */ }
  }
  return n;
}
