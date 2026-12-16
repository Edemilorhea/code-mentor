// What the CLI and the server share: where the one running server is recorded, and how a report gets its id.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// CODE_MENTOR_HOME moves everything (tests use it so they never touch the real server record)
export const HOME = process.env.CODE_MENTOR_HOME ? path.resolve(process.env.CODE_MENTOR_HOME) : path.join(os.homedir(), '.code-mentor');
export const STATE = path.join(HOME, 'shelf.json');        // the running server: pid, port, version. Gone when it stops.
export const LOCK = path.join(HOME, 'shelf.lock');         // held by the running server, so a second one never starts
export const REPORTS = path.join(HOME, 'shelf-reports.json'); // reports opened before, listed on the home page
export const LOG = path.join(HOME, 'shelf.log');

const require = createRequire(import.meta.url);
const own = require('../package.json').version, mentor = require('@edemilorhea/code-mentor/package.json').version;
// the server and the CLI that talks to it must run the same code; a difference means the server is from an older install
export const VERSION = `shelf ${own} / code-mentor ${mentor}`;

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}
export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// A report is a folder <project>/.code-mentor/output/docs/<name>/ holding guide.json and diff.json. Only such folders
// are served, so a request can never make the server read an arbitrary directory.
export function reportDir(dir) {
  const abs = path.resolve(dir), parts = abs.split(path.sep);
  const ok = parts.length >= 5 && parts.slice(-4, -1).join('/') === '.code-mentor/output/docs' && /^[\w.-]+$/.test(parts.at(-1))
    && ['guide.json', 'diff.json'].every((f) => { try { return fs.statSync(path.join(abs, f)).isFile(); } catch { return false; } });
  if (!ok) throw new Error(`不是 code-mentor 報告資料夾（要在 .code-mentor/output/docs/ 下，且有 guide.json、diff.json）：${abs}`);
  return abs;
}
// stable per folder; Windows paths are case-insensitive, so the same folder typed differently gets the same id
export function reportId(abs) {
  const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 10);
}
