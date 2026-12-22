import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const windows = process.platform === 'win32';
export const agent = 'code-mentor-qa';
const installHint = '無法確認 OpenCode V2 唯讀 agent code-mentor-qa，請執行 code-mentor-shelf setup 後重試。';

// Resolve npm's JS entry point instead of passing a .cmd shim through cmd.exe.
function executable(cli) {
  for (const entry of (process.env.PATH || '').split(path.delimiter)) {
    const dir = entry.replace(/^"|"$/g, '');
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, cli);
    try {
      const bin = windows ? `${file}.exe` : file;
      fs.accessSync(bin, fs.constants.X_OK);
      if (fs.statSync(bin).isFile()) return [bin];
    } catch { /* Try the next PATH entry or npm shim. */ }
    if (!windows || !fs.existsSync(`${file}.cmd`)) continue;
    for (const root of [path.join(dir, 'node_modules'), path.dirname(dir)]) {
      try {
        const pkg = path.join(root, ADAPTERS[cli].pkg);
        const { bin } = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
        const script = path.resolve(pkg, typeof bin === 'string' ? bin : bin[cli]);
        if (fs.statSync(script).isFile()) return [process.execPath, script];
      } catch { /* Not this npm layout. */ }
    }
  }
}

function resolveCommand(requested = 'auto') {
  if (typeof requested !== 'string' || (requested !== 'auto' && !Object.hasOwn(ADAPTERS, requested))) {
    throw new Error('答題工具只支援 auto、opencode、claude 或 codex。');
  }
  for (const cli of requested === 'auto' ? Object.keys(ADAPTERS) : [requested]) {
    const command = executable(cli);
    if (command) return { cli, command };
  }
  if (requested !== 'auto') throw new Error(`找不到 ${requested}，請確認已安裝並加入 PATH。`);
  throw new Error('找不到答題工具，請安裝 OpenCode、Claude Code 或 Codex，並加入 PATH。');
}

export function resolveCli(requested = 'auto') {
  return resolveCommand(requested).cli;
}

function checkAgent(json) {
  const profile = json?.data;
  if (profile?.id !== agent || profile.mode !== 'primary' || !Array.isArray(profile.permissions)) return false;
  // V2 returns inherited rules first. Only rules after the last blanket deny can grant access.
  const allowed = new Set();
  let restricted = false;
  for (const { action, resource, effect } of profile.permissions) {
    if (action === '*' && resource === '*' && effect === 'deny') {
      restricted = true;
      allowed.clear();
    } else if (restricted && effect !== 'deny') {
      if (effect !== 'allow' || !['read', 'glob', 'grep'].includes(action)) return false;
      if (resource === '*') allowed.add(action);
    }
  }
  return allowed.size === 3;
}

const ADAPTERS = {
  opencode: {
    pkg: 'opencode-ai',
    args: id => ['run', '--archived', '--agent', agent, '--format', 'json', ...(id ? ['--session', id] : [])],
    event(e, result, progress) {
      const part = e.part;
      if (e.type === 'error') throw new Error('OpenCode 答題失敗，請確認登入與模型設定。');
      if (e.sessionID) result.sessionId = e.sessionID;
      if (e.type === 'step_start') result.text = '';
      if (e.type === 'step_finish' && part?.reason === 'tool-calls') result.text = '';
      if (e.type === 'text' && typeof part?.text === 'string') result.text += part.text;
      if (e.type === 'tool_use') {
        if (part?.tool === 'read') {
          const file = path.win32.basename(String(part.state?.input?.path || '')).replace(/[\p{C}]/gu, '').slice(0, 60);
          progress?.(`正在讀 ${file || '程式碼'}`);
        } else if (part?.tool === 'grep' || part?.tool === 'glob') progress?.('正在搜尋程式碼');
      }
    },
  },
  claude: {
    pkg: '@anthropic-ai/claude-code',
    args: id => ['-p', '--permission-mode', 'plan', '--tools', 'Read,Grep,Glob', '--strict-mcp-config',
      '--output-format', 'json', ...(id ? ['--resume', id] : ['--session-id', randomUUID()])],
    event(e, result) {
      if (e.is_error || e.type !== 'result') throw new Error('Claude Code 答題失敗，請確認登入與工作階段。');
      result.sessionId = e.session_id;
      result.text = e.result;
    },
  },
  codex: {
    pkg: '@openai/codex',
    // Configured MCP servers run outside the command sandbox.
    args: id => ['exec', '--sandbox', 'read-only', '--json', '--ignore-user-config', '--ignore-rules',
      '-c', 'mcp_servers={}', '-c', 'features.apps=false', ...(id ? ['resume', id] : []), '-'],
    event(e, result, progress) {
      if (e.type === 'turn.failed') throw new Error('Codex 答題失敗，請確認登入與工作階段。');
      if (e.type === 'thread.started') result.sessionId = e.thread_id;
      if (e.type === 'item.started' && e.item?.type === 'command_execution') progress?.('正在查閱程式碼');
      if (e.type === 'item.completed' && e.item?.type === 'agent_message') result.text = e.item.text;
    },
  },
};

function invoke([bin, ...prefix], args, cwd, input, signal, onLine) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(bin, [...prefix, ...args], { cwd, shell: false, windowsHide: true, detached: !windows });
    let buffer = '';
    let failed = false;
    function fail(error) {
      if (failed) return;
      failed = true;
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        if (windows) {
          const killer = spawn(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
            { windowsHide: true, shell: false, stdio: 'ignore' });
          killer.on('error', () => child.kill());
          killer.on('exit', code => { if (code) child.kill(); });
        } else {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
        }
      }
      reject(error);
    }
    const abort = () => fail(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    child.on('error', () => fail(new Error('無法啟動答題工具，請確認 PATH 與專案目錄。')));
    // keep the end of stderr: when the CLI fails, its own message is the only clue to why
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    child.stdin.on('error', () => fail(new Error('無法送出問題，請確認 CLI 版本與登入狀態。')));
    child.stdin.end(input);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (failed) return;
      buffer += chunk;
      if (buffer.length > 16 * 1024 * 1024) return fail(new Error('答題工具輸出過大，請縮小問題範圍。'));
      if (!onLine) return;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      try {
        for (const line of lines) if (line.trim()) onLine(line);
      } catch (error) { fail(error); }
    });
    child.on('close', code => {
      signal.removeEventListener('abort', abort);
      if (failed) return;
      if (code !== 0) {
        const why = stderr.replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/).filter(Boolean).pop();
        return reject(new Error(`答題工具異常結束（${code}）${why ? `：${why.slice(0, 200)}` : ''}。請確認 CLI 版本、登入與工作階段。`));
      }
      resolve(buffer.trim());
    });
  });
}

const SESSION_ID = /^[a-zA-Z0-9][\w-]{0,127}$/;

export async function deleteSession(sessionId, cwd) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw new Error('工作階段 ID 格式不正確。');
  const { command } = resolveCommand('opencode');
  await invoke(command, ['session', 'delete', sessionId], cwd, '', AbortSignal.timeout(30000));
}

export async function runAnswer({ cli: requested, cwd, prompt, sessionId, onProgress, signal }) {
  const { cli, command } = resolveCommand(requested);
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('請輸入問題。');
  if (sessionId != null && (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId))) {
    throw new Error('工作階段 ID 格式不正確。');
  }
  const adapter = ADAPTERS[cli];
  const result = { text: '', sessionId };
  const controller = new AbortController();
  const abort = () => controller.abort(new Error('已取消答題。'));
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('答題逾時（120 秒），請稍後再試。')), 120_000);
  try {
    if (cli === 'opencode') {
      const url = `/api/agent/${agent}?location[directory]=${encodeURIComponent(path.resolve(cwd))}`;
      // A failed lookup is not always a missing agent (OpenCode itself may have failed): say what happened.
      const json = await invoke(command, ['api', 'get', url], cwd, '', controller.signal)
        .catch((e) => { throw controller.signal.reason || new Error(`無法向 OpenCode 確認 agent code-mentor-qa（${e.message}）。若 agent 未安裝，請執行 code-mentor-shelf setup。`); });
      if (!checkAgent(JSON.parse(json))) throw new Error(installHint);
    }
    onProgress?.('正在分析問題');
    const parse = line => adapter.event(JSON.parse(line), result, onProgress);
    const last = await invoke(command, adapter.args(sessionId), cwd, prompt, controller.signal, cli === 'claude' ? null : parse);
    if (last) parse(last);
    if (typeof result.text !== 'string' || typeof result.sessionId !== 'string' || !result.sessionId ||
        (sessionId && sessionId !== result.sessionId)) throw new Error(`${cli} 未回傳有效的答案與工作階段。`);
    result.text = result.text.trim().replace(/^(?:§\d+§\s*)+/u, '');
    if (!result.text) throw new Error(`${cli} 沒有回傳答案。`);
    return result;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${cli} 未回傳有效 JSON，請確認 CLI 版本。`);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
