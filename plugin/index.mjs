import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runCollect, runShow, runCheck, runBuild } from '../lib/run.mjs';
import { promptHelp, depthOf, scopeOf } from '../lib/prompt-help.mjs';

const SKILL_FILE = fileURLToPath(new URL('../skill/code-mentor/SKILL.md', import.meta.url));

function parseSkill(raw) {
  const m = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { description: 'code-mentor', content: raw };
  const d = m[1].match(/^description:\s*(.*)$/m);
  const description = (d?.[1] ?? 'code-mentor').trim().replace(/^(["'])(.*)\1$/, '$2');
  return { description, content: m[2] };
}

const obj = (properties, required) => ({ type: 'object', properties, ...(required ? { required } : {}), additionalProperties: false });
const str = description => ({ type: 'string', description });
const bool = description => ({ type: 'boolean', description });

export default {
  id: 'edemilorhea.code-mentor',
  async setup(ctx) {
    const dir = ctx.location.directory;
    const { description, content } = parseSkill(fs.readFileSync(SKILL_FILE, 'utf8'));

    const skills = await ctx.skill.transform(editor => {
      if (editor.get('code-mentor')) return; // 使用者已用 CLI 安裝
      editor.add({ id: 'code-mentor', name: 'code-mentor', description, path: SKILL_FILE, content });
    });

    const wrap = fn => async input => {
      try {
        const r = fn(input ?? {});
        return { content: r.text + (r.ok ? '' : '\n\n（失敗）') };
      } catch (e) {
        return { content: '錯誤：' + (e.stderr?.toString().trim() || e.message) };
      }
    };

    const tools = await ctx.tool.transform(editor => {
      editor.namespace({ name: 'code_mentor', description: 'code-mentor：把 git diff 做成情境導向 code 導讀的工具。' });
      const add = (name, description, input, run) => editor.add({
        name, description, options: { codemode: false, namespace: 'code_mentor' }, input, execute: wrap(run),
      });

      const dirArg = str('工作資料夾（預設用最近一次 collect 回報的資料夾）');
      add('collect', '比對分支／MR／range，在 .code-mentor/output/docs/<來源>-<hash>/ 寫出 diff.json 與 guide.json 骨架，回傳工作資料夾與檔案表格。同一來源預設沿用並覆蓋；使用者要求新副本時才設 new。',
        obj({
          base: str('比對基準 ref'),
          range: str('a..b 形式的範圍'),
          mr: str('MR／PR 編號（GitLab iid 或 GitHub PR 號碼）'),
          remote: str('MR 使用的 remote（預設 origin）'),
          target: str('MR 目標分支（抓不到 MR 資訊時使用）'),
          noWorktree: bool('只比到 HEAD，不含未 commit 的修改'),
          includeIgnored: bool('保留符合 .gitignore 的檔案'),
          keepCr: bool('保留 CR 字元'),
          new: bool('另開新副本資料夾，不覆蓋這個來源既有的產出（只在使用者要求時使用）'),
          module: str('模組模式：路徑或 pathspec，逗號分隔；讀出模組目前的完整檔案（不可與 base、range、mr 並用）'),
          moduleMr: str('模組模式：開發這個模組的 MR／PR 編號，逗號分隔；檔案取這些 MR 變更檔（與 module 並用時取聯集）'),
          at: str('模組模式：讀這個 ref 的版本（預設工作目錄；有 moduleMr 時預設最後一個 MR 的 head）'),
        }),
        i => {
          const opts = {};
          for (const k of ['base', 'range', 'mr', 'remote', 'target', 'module', 'at']) if (i[k] != null) opts[k] = String(i[k]);
          if (i.moduleMr != null) opts['module-mr'] = String(i.moduleMr);
          if (i.noWorktree) opts['no-worktree'] = true;
          if (i.includeIgnored) opts['include-ignored'] = true;
          if (i.keepCr) opts['keep-cr'] = true;
          if (i.new) opts.new = true;
          return runCollect(opts, dir);
        });

      add('show', '顯示指定檔案或 hunk 的 diff 內容。',
        obj({ ref: str('fileId、hunkId（f3#2）或路徑'), dir: dirArg }, ['ref']),
        i => runShow(i.ref, dir, i.dir));

      add('check', '檢查 guide.json 是否涵蓋 diff 並符合格式，回傳錯誤與警告。',
        obj({ dir: dirArg, stations: str('只列這幾站的訊息，逗號分隔（例：s1,s1a）；平行寫站的寫手用') }), i => runCheck(dir, i.dir, i.stations));

      add('build', '先 check，通過後在工作資料夾產生單檔離線 index.html 與 guide.md 並回傳路徑。',
        obj({ dir: dirArg, out: str('輸出目錄（預設就是工作資料夾）'), draft: bool('草稿：還沒寫的站不算錯誤，報告頂端標「草稿」；只在流程第 3.5 步確認功能總覽時用'), force: bool('check 有錯誤時仍強制 build') }),
        i => runBuild({ ...(i.dir ? { dir: String(i.dir) } : {}), ...(i.out ? { out: String(i.out) } : {}), draft: !!i.draft, force: !!i.force }, dir));
    });

    const commands = await ctx.command.transform(editor => {
      editor.add({
        name: 'code-mentor',
        description: '把目前分支／MR 的修改做成 code 導讀 HTML（可加 概覽｜導讀｜教學；--help 看怎麼下 prompt）',
        execute: async invocation => {
          const argument = String(invocation.prompt?.text ?? '').trim();
          if (/(^|\s)(--help|-h)(\s|$)/.test(argument)) {
            const text = `使用者要看 code-mentor 的用法。把下面的內容原樣回給使用者（保留標題與表格），不要呼叫任何工具，不要載入 skill，不要加其他說明：\n\n${promptHelp()}`;
            await ctx.session.prompt({ sessionID: invocation.sessionID, text, delivery: invocation.delivery });
            return;
          }
          const depth = depthOf(argument);
          const depthLine = depth
            ? `深度等級：${depth}（使用者用參數指定，以此為準）`
            : '深度等級：未用參數指定。依 code-mentor skill「深度等級」從使用者的話判斷，判斷不出來就用「導讀」。';
          const scope = scopeOf(argument);
          const scopeLine = scope
            ? `範圍：${scope}（使用者用參數指定）`
            : '範圍：未指定，依 skill「選擇比較範圍」判斷；路徑只給一個且看不出是看修改還是看全貌時，先問使用者一題';
          const res = await ctx.skill.list();
          const list = Array.isArray(res) ? res : (res?.data ?? []);
          const has = id => (list.some(s => s.id === id || s.name === id) ? '有' : '沒有');
          const text = `載入 code-mentor skill，照它的流程導讀這次修改。使用者需求：${argument || '導讀目前分支'}

本機偵測到的 skill（由 plugin 判斷，不要再自己猜）：
- implementation-understanding-tutor：${has('implementation-understanding-tutor')}
- change-understanding-review：${has('change-understanding-review')}
- diagram-design：${has('diagram-design')}

${depthLine}
${scopeLine}

依 code-mentor skill「內容大腦」選擇路徑，依「深度等級」決定等級並寫進 guide.json 的 depth。操作 diff 一律用 code_mentor 工具（collect、show、check、build），不要另外用 shell 呼叫 code-mentor CLI。`;
          await ctx.session.prompt({ sessionID: invocation.sessionID, text, delivery: invocation.delivery });
        },
      });
    });

    return async () => {
      await commands.dispose();
      await tools.dispose();
      await skills.dispose();
    };
  },
};
