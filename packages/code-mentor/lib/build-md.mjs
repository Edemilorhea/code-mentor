import { resolveRef } from './collect.mjs';
import { featSpines } from './check.mjs';
import { orderedGuide } from './order.mjs';
import { DEPTH_INFO } from './prompt-help.mjs';
import { resolveTables, groupTables, markChanges, reasonsFor, CARD_TXT } from './efsnapshot.mjs';
import { withCards } from './efmigration.mjs';

const ST = { done: '✅ 已完成', unverified: '⚠️ 未驗證', gap: '❌ 缺口' };
const ICON = { why: '💡', good: '✅', risk: '⚠️', bug: '🐞', info: 'ℹ️', what: '📝', how: '🔧', syntax: '📖' };
const LABEL = { what: '改了什麼', how: '怎麼改', why: '為什麼', syntax: '語法／用法' };
const MOD_LABEL = { what: '做什麼', how: '怎麼做' };
const mid = (s) => String(s ?? '').replace(/["\n\r]/g, ' ').replace(/[\[\](){}|<>]/g, ' ').trim() || '_';

function diffBlock(diff, ref, notes) {
  const r = resolveRef(diff, ref);
  if (!r) return '';
  const f = r.file;
  const hunks = r.hunk ? [r.hunk] : f.hunks;
  const mod = diff.source?.mode === 'module';
  const stat = mod ? `${f.loc ?? 0} 行` : `${f.status}, +${f.additions} −${f.deletions}`;
  const out = [`**${f.path}** (${stat}) \`${r.hunk ? r.hunk.id : f.id}\``, ''];
  const body = [];
  for (const h of hunks) {
    if (mod) body.push(`L${h.newStart}–L${h.newStart + h.lines.length - 1}`, '```');
    else body.push('```diff', h.header);
    for (const l of h.lines) body.push(mod ? l.s : l.t + l.s);
    body.push('```');
    for (const n of notes) {
      if (n.hunk !== h.id && n.hunk !== f.id && n.hunk !== f.path) continue;
      const k = n.side === 'old' ? 'o' : 'n';
      if (h.lines.some((l) => l[k] === n.line)) {
        const rg = n.to > n.line ? `L${n.line}–L${n.to}` : `L${n.line}`;
        body.push(`> 💬 ${n.tier === 'detail' ? '（細部）' : ''}${n.step ? `(${n.step}) ` : ''}[${(mod && MOD_LABEL[n.kind]) || LABEL[n.kind] || n.kind || 'info'}] ${rg}${n.side === 'old' ? '(舊)' : ''}: ${String(n.text).replace(/\n+/g, ' ')}${n.see ? ` → ${n.see}` : ''}`);
      }
    }
    body.push('');
  }
  if (f.generated) out.push('<details><summary>展開產生檔 diff</summary>', '', ...body, '</details>', '');
  else out.push(...body);
  return out.join('\n');
}

function unit(diff, s, lines) {
  for (const c of s.callouts || []) lines.push(`> ${ICON[c.kind] || ''} **${c.title || LABEL[c.kind] || c.kind}**`, ...String(c.text || '').split('\n').map((t) => '> ' + t), '');
  for (const ref of s.hunks || []) lines.push(diffBlock(diff, ref, s.notes || []));
}

// chain lines as code with a "// note" column, padded by display width (CJK counts 2); old chains split on 3+ spaces
function chainText(c) {
  const w = (s) => [...s].reduce((n, ch) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 2 : 1), 0);
  const rows = String(c).replace(/\s+$/, '').split('\n').map((l) => {
    const m = /^(.*?\S)\s+\/\/\s?(.*)$/.exec(l) || /^(\s*\S.*?)\s{3,}(\S.*)$/.exec(l);
    return m ? [m[1], m[2].split(/\s{3,}/).join(' · ')] : [l, ''];
  });
  const col = Math.max(...rows.filter((r) => r[1]).map((r) => w(r[0])), 0) + 2;
  return rows.map(([a, b]) => (b ? a + ' '.repeat(col - w(a)) + '// ' + b : a));
}

export function buildMd(diff, guide, opts = {}) {
  const L = [];
  // guide.md follows the default reading order (orderedGuide falls back to it for an unknown id)
  const ORD = orderedGuide(guide, null);
  const gf = guide.files || {};
  L.push(`# ${guide.title || 'Code Mentor'}`, '');
  const depth = guide.depth || '導讀';
  const isMod = diff.source?.mode === 'module';
  const scope = isMod ? '模組' : 'Diff';
  const scopeInfo = isMod ? '讀模組目前的完整檔案' : '讀這次的修改';
  if (opts.draft) L.push(`> **草稿：${opts.draft} 站還沒寫，這不是完成的報告**`, '');
  L.push(`> 範圍與深度：${scope}:${depth}（${scopeInfo}；${DEPTH_INFO[depth] || ''}）`, '');
  if (isMod) {
    L.push(`> 模組：${(diff.source.paths || []).map((p) => `\`${p}\``).join('、')}（版本 ${diff.source.at ? `\`${diff.source.at}\`` : '工作目錄'}）　分支：\`${diff.branch}\`　日期：${diff.date}${diff.uncommitted ? '　含未 commit 變更' : ''}`, '');
    for (const m of diff.source.mrs || []) L.push(`> MR !${m.iid}：${m.url ? `[${m.title || m.iid}](${m.url})` : m.title || ''}${m.author ? `　作者：${m.author}` : ''}`, '');
    if (diff.missing?.length) L.push(`> 已不存在的檔案：${diff.missing.map((p) => `\`${p}\``).join('、')}`, '');
  } else L.push(`> 基準：\`${diff.base}\`（${diff.baseline}）→ ${diff.target}　分支：\`${diff.branch}\`　日期：${diff.date}`, '');
  const mr = diff.source?.mr;
  if (mr) {
    L.push(`> MR !${mr.iid}：${mr.url ? `[${mr.title || mr.iid}](${mr.url})` : mr.title || ''}　作者：${mr.author || '?'}　目標：\`${mr.target || '?'}\``, '');
    if (mr.description) L.push('<details><summary>MR 說明</summary>', '', mr.description, '', '</details>', '');
  }
  if (guide.summary) L.push(guide.summary, '');
  if (guide.need) L.push(`**需求**：${guide.need}（意圖：${guide.intent || 'Unknown'}）`, '');
  if (isMod) L.push(`共 ${diff.files.length} 個檔案，${diff.files.reduce((a, f) => a + (f.loc || 0), 0)} 行`, '');
  else {
    const adds = diff.files.reduce((a, f) => a + f.additions, 0), dels = diff.files.reduce((a, f) => a + f.deletions, 0);
    L.push(`共 ${diff.files.length} 個檔案，+${adds} −${dels}`, '');
  }
  if (diff.commits?.length) L.push('<details><summary>Commits</summary>', '', ...diff.commits.map((c) => `- \`${c.hash}\` ${c.subject}`), '', '</details>', '');

  const ruleIds = (v) => (v == null || v === '' ? [] : [].concat(v));
  const ruleText = (id) => (guide.rules || []).find((r) => r.id === id)?.rule || '';
  if (guide.schemaChanges?.length) {
    const sts = new Map((guide.scenarios || []).flatMap((sc) => sc.stations || []).map((s) => [s.id, s.title || s.id]));
    const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    L.push('## 資料庫改動', '', '程式要跑起來，下面每一項都要先套用到資料庫。', '', '| 資料庫 | 改動 | 原因 | 沒套用會怎樣 | 怎麼套用 | 站 |', '|---|---|---|---|---|---|');
    for (const c of guide.schemaChanges) L.push(`| ${[c.db, c.change, c.why, c.ifMissing, c.how, c.station ? sts.get(c.station) || c.station : ''].map(cell).join(' | ')} |`);
    L.push('');
  }
  if (guide.features?.length) {
    const sts = new Map((guide.scenarios || []).flatMap((sc) => sc.stations || []).map((s) => [s.id, s.title || s.id]));
    L.push('## 功能總覽', '');
    ORD.feats.forEach(({ f, n }) => {
      L.push(`### ${n}. ${f.title || ''} ${ST[f.status] || ''}`, '');
      const featureRuleIds = f.rules?.length ? f.rules : featSpines(f).flatMap((pid) => (guide.spines || []).find((x) => x.id === pid)?.steps || []).flatMap((step) => ruleIds(step.rule));
      const legacyRuleRows = !f.requirement && !f.constraint && !f.support && !f.what && !f.why;
      if (legacyRuleRows) for (const id of [...new Set(featureRuleIds)]) {
        const rule = (guide.rules || []).find((x) => x.id === id);
        L.push(`- **需求**：${rule?.rule || id}`);
      }
      if (f.requirement) L.push(`- **需求**：${f.requirement}`);
      if (f.constraint) L.push(`- **設計約束**：${f.constraint}`);
      if (f.support) L.push(`- **開發配套**：${f.support}`);
      if (f.what) L.push(`- **能做什麼**：${f.what}`);
      if (f.why) L.push(`- **為什麼**：${f.why}`);
      for (const pid of featSpines(f)) { const p = (guide.spines || []).find((x) => x.id === pid); if (p) L.push(`- **主線**：${p.title || p.id}`); }
      if (f.stations?.length) L.push(`- **看 code**：${f.stations.map((id) => sts.get(id) || id).join('、')}`);
      if (f.source) L.push(`- **來源**：${f.source}`);
      L.push('');
    });
  }
  if (guide.spines?.length) {
    const sts = new Map((guide.scenarios || []).flatMap((sc) => sc.stations || []).map((s) => [s.id, (s.title || s.id) + (s.shared ? '（共用）' : '')]));
    const src = (x) => (x.ref ? `\`${x.ref}\`` : x.unverified ? '未驗證' : '');
    const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    L.push('## 主線', '', '先讀主線看整條路，需要細節再讀下面的站。', '');
    ORD.spines.forEach(({ s, n }) => {
      L.push(`### ${n}. ${s.title || s.id}`, '');
      if (s.text) L.push(s.text, '');
      if (s.diagram?.nodes?.length) L.push(mermaid(s.diagram), '');
      if (s.diagramFile) L.push(`[開啟完整圖](${s.diagramFile})`, '');
      if (s.steps?.length) {
        L.push('| # | 檔案 | 做什麼 | 寫入 | 站 | 出處 |', '|---|---|---|---|---|---|');
        s.steps.forEach((st, k) => { const f = diff.files.find((x) => x.id === String(st.file || '').split('#')[0] || x.path === st.file); L.push(`| ${k + 1} | ${cell(f ? f.path : st.file)} | ${cell(st.does)}${ruleIds(st.rule).map((id) => `　為了：${id} ${cell(ruleText(id))}`).join('')} | ${st.writes ? '⇒ ' + cell(st.writes) : ''} | ${cell(sts.get(st.station) || st.station)} | ${src(st)} |`); });
        L.push('');
      }
      if (s.example?.length) {
        L.push('**一筆範例資料**' + (s.exampleCase ? `：${s.exampleCase}` : ''), '', '| 表 | 新增／修改 | 這一列 | 串到 | 出處 |', '|---|---|---|---|---|');
        s.example.forEach((r) => L.push(`| ${cell(r.table)} | ${cell(r.op)} | ${cell(r.row)} | ${cell(r.link)} | ${src(r)} |`));
        L.push('');
      }
      if (s.failure?.length) {
        L.push('**失敗路徑**', '', '| 哪一步失敗 | 會留下什麼 | 怎麼補救 | 出處 |', '|---|---|---|---|');
        s.failure.forEach((f) => L.push(`| ${cell(f.when)} | ${cell(f.leaves)} | ${cell(f.fix)} | ${src(f)} |`));
        L.push('');
      }
      if (s.recall) L.push(`**重述題**：${s.recall}`, '');
    });
  }
  const groups = groupTables(markChanges(resolveTables(guide, opts.root).tables, diff));
  const multiDb = groups.length > 1 || !!groups[0]?.database;
  const dbTables = groups.flatMap((x) => x.tables);
  const schemaFiles = diff.files.filter((f) => f.schema);
  if (dbTables.length || schemaFiles.length) L.push('## 資料表', '');
  if (dbTables.length) {
    const sts = new Map([...(guide.scenarios || []).flatMap((sc) => sc.stations || []), ...(guide.spines || [])].map((s) => [s.id, s.title || s.id]));
    const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const links = guide.crossDbLinks || [];
    if (links.length) {
      L.push('### 跨資料庫的對應', '', '兩個資料庫之間沒有外鍵，靠程式對應的欄位。', '', '| 從 | 到 | 怎麼對應 | 規則 |', '|---|---|---|---|');
      for (const x of links) L.push(`| ${[x.from && `\`${x.from}\``, x.to && `\`${x.to}\``, x.text, ruleIds(x.rule).map((id) => `${id} ${ruleText(id)}`.trim()).join('、')].map(cell).join(' | ')} |`);
      L.push('');
    }
    for (const t of dbTables) {
      const head = [t.entity && `Entity \`${t.entity}\``, t.db, t.access, t.status === 'unverified' ? '未驗證' : ''].filter(Boolean).join('　');
      const gr = groups.find((x) => x.tables[0] === t);
      if (multiDb && gr) L.push(`### ${gr.database || '未指定資料庫'}`, '');
      L.push(`${multiDb ? '####' : '###'} ${t.table || t.name || t.id}${t.change === 'added' ? '（新表）' : t.change === 'modified' ? '（有改欄位）' : ''}`, '');
      if (head) L.push(head, '');
      if (t.junction) L.push(`關聯表：${t.junction[0]} 多對多 ${t.junction[1]}`, '');
      if (t.stations?.length) L.push(`用到的站：${t.stations.map((id) => sts.get(id) || id).join('、')}`, '');
      if (t.purpose) L.push(t.purpose, '');
      const used = t.columns.filter((c) => c.used || c.change);
      if (used.length) {
        L.push('| 欄位 | 型別 | Null | 長度 | 鍵 | 意義 | 來源 |', '|---|---|---|---|---|---|---|');
        for (const c of used) {
          const vals = c.values && typeof c.values === 'object' ? `（${Object.entries(c.values).map(([k, v]) => `${k}=${v}`).join('、')}）` : '';
          const tag = c.change === 'added' ? '（新增）' : c.change === 'modified' ? '（修改）' : '';
          L.push(`| ${cell(c.name + tag)} | ${cell(c.type)} | ${c.nullable == null ? '' : c.nullable ? '是' : '否'} | ${c.maxLength ?? ''} | ${cell(c.key)} | ${cell((c.meaning || '') + vals + ruleIds(c.rule).map((id) => `（規則 ${id}）`).join(''))} | ${cell(c.source)} |`);
        }
        L.push('');
      }
      L.push(`完整 ${t.total} 個欄位見 HTML`, '');
    }
  }
  if (schemaFiles.length) {
    L.push('### 這次結構變更（由 migration 推出）', '', '和上面「這個功能用到的資料表」不同：這裡只列這次 migration 新增、修改或刪除的表與欄位。', '');
    for (const f of schemaFiles) {
      L.push(`#### \`${f.path}\``, '');
      for (const t of withCards(f.schema.tables)) {
        L.push(`**${t.name}**（${t.change}${t.seed ? `，種子 ${t.seed} 筆` : ''}）`, '');
        if (t.junction) L.push(`- **關聯表**：${t.junction[0]} 多對多 ${t.junction[1]}`);
        for (const k of t.fks) L.push(`- **關聯**：${k.column} → ${k.toTable}（${CARD_TXT[k.card] || ''}）`);
        if (t.junction || t.fks.length) L.push('');
        for (const x of reasonsFor(guide, t.name)) {
          if (x.why) L.push(`- **原因**：${x.why}`);
          if (x.ifMissing) L.push(`- **沒套用會怎樣**：${x.ifMissing}`);
        }
        if (reasonsFor(guide, t.name).length) L.push('');
        L.push('| 欄位 | 型別 | Nullable | MaxLength | 異動 |', '|---|---|---|---|---|',
          ...t.columns.map((c) => `| ${c.name} | ${c.type} | ${c.nullable ?? ''} | ${c.maxLength ?? ''} | ${c.change} |`), '');
      }
    }
  }

  if (guide.mechanisms?.length || guide.logic?.length) L.push('## 邏輯與機制', '');
  if (guide.mechanisms?.length) {
    L.push('### 機制', '');
    for (const m of guide.mechanisms) {
      L.push(`#### ${m.title || m.id}`, '');
      if (m.problem) L.push(`**問題**：${m.problem}`, '');
      if (m.text) L.push(m.text, '');
      if (m.diagram?.nodes?.length) L.push(mermaid(m.diagram), '');
      if (m.diagramFile) L.push(`[開啟完整圖](${m.diagramFile})`, '');
      unit(diff, m, L);
    }
  }
  if (guide.logic?.length) {
    const title = (id) => (guide.scenarios || []).flatMap((sc) => sc.stations || []).find((s) => s.id === id)?.title || id;
    L.push('### 邏輯導讀', '');
    for (const lg of guide.logic) {
      L.push(`#### ${lg.question}`, '', `屬於：${title(lg.station)}`, '');
      if (lg.situation) L.push(`**情境**：${lg.situation}`, '');
      if (lg.input) L.push(`**輸入**：${lg.input}`, '');
      (lg.steps || []).forEach((st, i) => {
        L.push(`**(${i + 1}) ${st.title || ''}**`, '');
        if (st.text) L.push(st.text, '');
        L.push(diffBlock(diff, st.hunk, [{ hunk: st.hunk, line: st.line, to: st.to, side: st.side, kind: st.kind, text: st.title || '' }]));
      });
      if (lg.result) L.push(`**結果**：${lg.result}`, '');
      if (lg.handoff) L.push(`**交給誰**：${lg.handoff}`, '');
      if (lg.failure) L.push(`**失敗時**：${lg.failure}`, '');
    }
  }

  L.push('## 依情境', '');
  for (const { sc, stations } of ORD.scens) {
    L.push(`### 情境：${sc.title || sc.id}${sc.actor ? `（${sc.actor}）` : ''}`, '');
    // numbers come from the written order, so a station keeps its number in every reading order
    const nums = {};
    { let top = 0; const sub = {}; for (const s of sc.stations || []) { if (!s.parent) nums[s.id] = String(++top); else { sub[s.parent] = (sub[s.parent] || 0) + 1; nums[s.id] = `${sc.stations.some((x) => x.id === s.parent) ? topNo(sc, s.parent) : '?'}-${String.fromCharCode(96 + sub[s.parent])}`; } } }
    for (const s of stations) {
      const num = nums[s.id];
      L.push(`#### ${s.parent ? '↳ ' : ''}${num}. ${s.title || s.id}${s.shared ? '（共用）' : ''}${s.change ? ` \`${s.change}\`` : ''} ${ST[s.status] || ''}`, '');
      if (s.situation) L.push(`- **情境**：${s.situation}`);
      if (s.purpose) L.push(`- **為了完成**：${s.purpose}`);
      if (s.did) L.push(`- **我做了**：${s.did}`);
      L.push('');
      if (s.chain) L.push('**呼叫鏈**', '', '```text', ...chainText(s.chain), '```', '');
      unit(diff, s, L);
    }
  }

  if (isMod) L.push('## 檔案總覽', '', '| 檔案 | 行數 | 說明 |', '|---|---|---|');
  else L.push('## 檔案總覽', '', '| 檔案 | 狀態 | +/− | 說明 |', '|---|---|---|---|');
  for (const f of diff.files) {
    const g = gf[f.path] || {};
    const desc = String(g.summary || (g.skip ? '略過：' + g.skip : '')).replace(/\|/g, '\\|').replace(/\n/g, ' ');
    if (isMod) {
      const flags = [f.generated && '產生檔', f.large && '大檔案', f.binary && '二進位'].filter(Boolean).join('、');
      L.push(`| \`${f.path}\`${flags ? `（${flags}）` : ''} | ${f.loc ?? 0} | ${desc} |`);
      continue;
    }
    const flags = [f.generated && '產生檔', f.large && '大修改'].filter(Boolean).join('、');
    L.push(`| \`${f.path}\` | ${f.status}${flags ? `（${flags}）` : ''} | +${f.additions} −${f.deletions} | ${desc} |`);
  }
  L.push('');
  for (const f of diff.files.filter((x) => x.generated)) {
    const g = gf[f.path] || {};
    L.push(`### 產生檔：\`${f.path}\``, '', g.summary || '', '', g.explain || '', '');
  }
  for (const f of diff.files) {
    const g = gf[f.path] || {};
    if (g.mapping?.length) L.push(`### Entity 設定 ↔ Migration：\`${f.path}\``, '', ...g.mapping.map((m) => `- \`${m.from}\` ↔ \`${m.to}\`：${String(m.text || '').replace(/\n+/g, ' ')}`), '');
  }

  L.push('## 證據與未知', '');
  if (guide.evidence) L.push(`**證據**：${guide.evidence}`, '');
  if (guide.outOfScope?.length) L.push('**範圍外**', ...guide.outOfScope.map((x) => '- ' + x), '');
  if (guide.unknowns?.length) L.push('**未知**', ...guide.unknowns.map((x) => '- ' + x), '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n');
}

function topNo(sc, id) {
  let n = 0;
  for (const s of sc.stations) { if (!s.parent) n++; if (s.id === id) return n; }
  return '?';
}

function mermaid(d) {
  const ids = new Map(d.nodes.map((n, i) => [n.id, 'n' + i]));
  if (d.type === 'state') {
    const o = ['```mermaid', 'stateDiagram-v2'];
    d.nodes.forEach((n) => o.push(`  state "${mid(n.label)}" as ${ids.get(n.id)}`));
    (d.edges || []).forEach((e) => ids.has(e.from) && ids.has(e.to) && o.push(`  ${ids.get(e.from)} --> ${ids.get(e.to)}${e.label ? ': ' + mid(e.label) : ''}`));
    return o.concat('```').join('\n');
  }
  const o = ['```mermaid', 'flowchart LR'];
  d.nodes.forEach((n) => o.push(`  ${ids.get(n.id)}["${mid(n.label)}"]`));
  (d.edges || []).forEach((e) => ids.has(e.from) && ids.has(e.to) && o.push(`  ${ids.get(e.from)} ${e.dashed ? '-.->' : '-->'}${e.label ? `|${mid(e.label)}|` : ''} ${ids.get(e.to)}`));
  return o.concat('```').join('\n');
}
