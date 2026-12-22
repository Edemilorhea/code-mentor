import { execFileSync } from 'node:child_process';

// Run git without a shell; large buffer for big diffs.
export const git = (args, cwd) =>
  // windowsHide: a parent without a console would flash one window per git call on Windows.
  execFileSync('git', args, { windowsHide: true, cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

export const tryGit = (args, cwd) => {
  try { return git(args, cwd).trim(); } catch { return null; }
};
