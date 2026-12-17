// Public API for other packages (code-mentor-shelf). Everything exported here is a contract: changing a signature
// needs a minor version bump and a matching change in packages/shelf. Nothing else in lib/ is public.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export { workDir, loadWork, resolveRef } from './collect.mjs';
export { runBuild, runCheck } from './run.mjs';
export { rootOf } from './check.mjs';
export { rewrapHtml } from './build-html.mjs';

// The viewer's design tokens (colours, fonts, light theme), for pages that should look like a report.
export function baseCss() { return fs.readFileSync(fileURLToPath(new URL('../templates/css-base.css', import.meta.url)), 'utf8'); }

// The newest change to the viewer (page templates and the code that assembles them). A report whose index.html is
// older was built by an earlier viewer and should be built again before it is shown.
const VIEWER = [new URL('../templates/', import.meta.url), new URL('./build-html.mjs', import.meta.url)];
export function viewerStamp() {
  let t = 0;
  for (const u of VIEWER) {
    const p = fileURLToPath(u), st = fs.statSync(p);
    if (!st.isDirectory()) { t = Math.max(t, st.mtimeMs); continue; }
    for (const name of fs.readdirSync(p)) t = Math.max(t, fs.statSync(fileURLToPath(new URL(name, u))).mtimeMs);
  }
  return t;
}
