import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(__dirname, '..');
const dataDir = path.join(siteDir, 'data');
const assetsDir = path.join(siteDir, 'assets');
const distDir = path.join(siteDir, 'dist');

fs.mkdirSync(distDir, { recursive: true });

const siteUrl = (process.env.SITE_URL || 'https://jaychen352401.github.io/ai-math-tracker').replace(/\/+$/, '');
const baseline = JSON.parse(fs.readFileSync(path.join(dataDir, 'baseline.json'), 'utf8'));
const updatesDoc = fs.existsSync(path.join(dataDir, 'updates.json'))
  ? JSON.parse(fs.readFileSync(path.join(dataDir, 'updates.json'), 'utf8'))
  : { updated_at: null, items: [] };
const stateDoc = fs.existsSync(path.join(dataDir, 'sources-state.json'))
  ? JSON.parse(fs.readFileSync(path.join(dataDir, 'sources-state.json'), 'utf8'))
  : { last_run: null, sources: {} };

const updatedAt = stateDoc.last_run || updatesDoc.updated_at || new Date().toISOString();
const updatedCST = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(updatedAt));

// Copy hero.jpg
const heroSrc = path.join(assetsDir, 'hero.jpg');
if (fs.existsSync(heroSrc)) {
  fs.copyFileSync(heroSrc, path.join(distDir, 'hero.jpg'));
}

// Flatten baseline items for machine-readable exports
const baselineItems = baseline.pages.flatMap(p =>
  p.entries.map(i => ({
    id: `baseline-${String(i.num).padStart(3, '0')}`,
    num: i.num,
    team: i.team,
    date: i.date,
    field: i.field,
    grade: i.grade,
    grade_label: baseline.grades[i.grade] || i.grade,
    state: i.state,
    state_label: baseline.states[i.state] || i.state,
    title: i.title,
    desc: i.desc,
    block: i.block,
    chapter: p.title,
    alias: i.alias || '',
    links: (i.links || []).map(k => ({
      label: baseline.refs[k]?.[0] || k,
      url: baseline.refs[k]?.[1] || '',
    })).filter(l => l.url),
    auto_fetched: false,
  }))
);

const autoItems = (updatesDoc.items || []).map((i, idx) => ({
  ...i,
  num: baselineItems.length + idx + 1,
  grade_label: baseline.grades[i.grade] || '自动检索',
  state_label: baseline.states[i.state] || i.state,
  block: i.supplementary ? 'arxiv' : 'auto',
  chapter: i.supplementary ? '自动检索 · arXiv 预印本' : '自动检索 · 官方仓库与复核页更新',
}));

const allItems = [...autoItems, ...baselineItems];
const sourcesList = Object.entries(stateDoc.sources || {}).map(([key, s]) => ({ id: key, ...s }));

// 1. dist/data.json — complete index
const fullData = {
  schema_version: '1.0',
  title: baseline.title,
  site_url: siteUrl,
  updated_at: updatedAt,
  updated_at_cst: `${updatedCST} (UTC+8)`,
  counts: {
    total: allItems.length,
    baseline: baselineItems.length,
    auto_updates: autoItems.length,
    official_auto_updates: autoItems.filter(i => !i.supplementary).length,
    arxiv_auto_updates: autoItems.filter(i => i.supplementary).length,
  },
  sources: sourcesList,
  items: allItems,
};
fs.writeFileSync(path.join(distDir, 'data.json'), JSON.stringify(fullData, null, 2), 'utf8');

// 2. dist/latest.json — compact feed for ChatGPT Actions / fast retrieval
const latestItems = allItems.slice(0, 30);
const latestData = {
  schema_version: '1.0',
  title: 'AI 数学突破 · 最新检索更新',
  updated_at: updatedAt,
  updated_at_cst: `${updatedCST} (UTC+8)`,
  total_tracked: allItems.length,
  auto_updates_count: autoItems.length,
  baseline_count: baselineItems.length,
  sources_summary: sourcesList.map(s => ({ id: s.id, name: s.name, status: s.status, added: s.added ?? 0, latest_date: s.latest_date || null })),
  latest_items: latestItems,
};
fs.writeFileSync(path.join(distDir, 'latest.json'), JSON.stringify(latestData, null, 2), 'utf8');

// 3. dist/updates.md — clean Markdown digest for ChatGPT browsing
const mdLines = [
  '# AI 在数学上的突破 · 自动检索更新摘要',
  '',
  `- **最后检索时间**：${updatedCST} (UTC+8) / \`${updatedAt}\``,
  `- **总条目数**：${allItems.length}（原图及图后基线 ${baselineItems.length} 条 + 自动检索新增 ${autoItems.length} 条）`,
  `- **网页入口**：${siteUrl}/`,
  `- **完整 JSON 接口**：${siteUrl}/data.json`,
  `- **最新更新 JSON**：${siteUrl}/latest.json`,
  '',
  '## 监控数据源状态',
  '',
  '| 数据源 | 状态 | 最近变更时间 | 新增 |',
  '| :--- | :--- | :--- | :--- |',
  ...(sourcesList.length
    ? sourcesList.map(s => `| [${s.name}](${s.url}) | ${s.status === 'ok' ? '正常' : '异常'} | ${(s.latest_date || '-').slice(0, 16).replace('T', ' ')} | +${s.added ?? 0} |`)
    : ['| 尚未执行首次自动检索 | - | - | - |']),
  '',
  '## 自动检索到的最新成果',
  '',
];

if (autoItems.length === 0) {
  mdLines.push('当前暂无基线（2026-12-27）之后的自动检索新增条目。');
} else {
  for (const item of autoItems.slice(0, 40)) {
    const linksStr = (item.links || []).map(l => `[${l.label}](${l.url})`).join(' · ');
    mdLines.push(`### [${item.team}] ${item.title}`);
    mdLines.push(`- **日期**：${item.published_at ? item.published_at.slice(0, 10) : item.date} ｜ **来源**：${item.source_label || item.source} ｜ **状态**：${item.state_label}`);
    if (item.desc) mdLines.push(`- **摘要**：${item.desc}`);
    if (linksStr) mdLines.push(`- **链接**：${linksStr}`);
    mdLines.push('');
  }
}

mdLines.push('## 基线重点更新（2026-12-27）', '');
for (const item of baselineItems.filter(i => i.block === 'new' || i.grade === 'SSS')) {
  const linksStr = (item.links || []).slice(0, 2).map(l => `[${l.label}](${l.url})`).join(' · ');
  mdLines.push(`- **#${String(item.num).padStart(3, '0')} [${item.team} · ${item.grade}] ${item.title}**（${item.date}，${item.state_label}）：${item.desc} ${linksStr}`);
}
fs.writeFileSync(path.join(distDir, 'updates.md'), mdLines.join('\n') + '\n', 'utf8');

// 4. dist/llms.txt — LLM discovery manifest
const llmsTxt = `# AI 在数学上的突破｜2026 成果自动检索索引

> 本站点自动追踪 OpenAI (openai/math)、Anthropic (anthropics/formal-math)、Andrew Sutherland 独立 Lean 复核页以及 arXiv 形式化数学预印本，供人类与 ChatGPT 等大模型检索最新 AI 数学进展。

- 最后更新时间: ${updatedAt}
- 总条目数: ${allItems.length} (基线 ${baselineItems.length} + 自动检索新增 ${autoItems.length})

## 推荐检索入口
- [最新更新摘要 (Markdown)](${siteUrl}/updates.md): 最适合大模型直接阅读的近期新增与 SSS 级基线条目
- [最新 30 条 (JSON)](${siteUrl}/latest.json): 轻量结构化 JSON，含数据源健康状态
- [完整全量索引 (JSON)](${siteUrl}/data.json): 包含全部历史基线 + 自动检索更新
- [Atom 订阅源 (XML)](${siteUrl}/feed.xml): 标准 RSS/Atom 订阅源
- [OpenAPI 3.1 描述](${siteUrl}/openapi.json): 可直接导入 ChatGPT Custom GPT Actions
- [可视化网页](${siteUrl}/): 支持关键词、团队、领域、分级、状态筛选与 CSV 导出
`;
fs.writeFileSync(path.join(distDir, 'llms.txt'), llmsTxt, 'utf8');

// 5. dist/feed.xml — Atom feed
const escXml = s => String(s || '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const feedEntries = autoItems.slice(0, 30).map(item => {
  const linkUrl = item.links?.[0]?.url || `${siteUrl}/`;
  const pub = item.published_at || updatedAt;
  return `  <entry>
    <id>${escXml(item.id)}</id>
    <title>${escXml(`[${item.team}] ${item.title}`)}</title>
    <link href="${escXml(linkUrl)}"/>
    <updated>${escXml(pub)}</updated>
    <summary>${escXml(item.desc || item.title)}</summary>
  </entry>`;
}).join('\n');

const feedXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>AI 在数学上的突破 · 自动检索更新</title>
  <id>${escXml(siteUrl)}/</id>
  <updated>${escXml(updatedAt)}</updated>
  <link href="${escXml(siteUrl)}/feed.xml" rel="self"/>
  <link href="${escXml(siteUrl)}/"/>
${feedEntries}
</feed>
`;
fs.writeFileSync(path.join(distDir, 'feed.xml'), feedXml, 'utf8');

// 6. dist/openapi.json — Custom GPT Action schema
const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'AI 数学突破自动检索索引 API',
    description: '读取静态托管的 AI 数学突破最新检索结果、数据源状态与完整历史索引（GPT / Claude / 独立复核 / arXiv）。',
    version: '1.0.0',
  },
  servers: [{ url: siteUrl }],
  paths: {
    '/latest.json': {
      get: {
        operationId: 'getLatestUpdates',
        summary: '获取最新 30 条 AI 数学突破与自动检索更新',
        responses: {
          '200': {
            description: '成功返回最新条目与各监控源状态',
            content: { 'application/json': { schema: { type: 'object' } } },
          },
        },
      },
    },
    '/data.json': {
      get: {
        operationId: 'getFullIndex',
        summary: '获取全部历史基线 + 自动检索更新的完整 JSON 索引',
        responses: {
          '200': {
            description: '成功返回全量条目索引',
            content: { 'application/json': { schema: { type: 'object' } } },
          },
        },
      },
    },
    '/updates.md': {
      get: {
        operationId: 'getUpdatesMarkdown',
        summary: '获取 Markdown 格式的最新更新摘要',
        responses: {
          '200': {
            description: '成功返回 Markdown 摘要',
            content: { 'text/markdown': { schema: { type: 'string' } } },
          },
        },
      },
    },
  },
};
fs.writeFileSync(path.join(distDir, 'openapi.json'), JSON.stringify(openapi, null, 2), 'utf8');

// 7. dist/index.html — Interactive site preserving original design + auto-update UI
const fields = [...new Set([
  ...baselineItems.map(i => i.field),
  ...autoItems.map(i => i.field),
])].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

const escHtml = s => String(s || '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const selectHtml = (id, name, values) =>
  `<select id="${id}" aria-label="${escHtml(name)}"><option value="">${escHtml(name)}</option>` +
  values.map(([k, v]) => `<option value="${escHtml(k)}">${escHtml(v)}</option>`).join('') +
  '</select>';

const optsHtml =
  selectHtml('team', '全部团队', [['GPT', 'GPT 栏'], ['Claude', 'Claude 栏'], ['复核', '独立复核'], ['arXiv', 'arXiv 预印本']]) +
  selectHtml('field', '全部领域', fields.map(f => [f, f])) +
  selectHtml('rank', '原图分级', Object.entries(baseline.grades).map(([k, v]) => [k, `${k} · ${v}`])) +
  selectHtml('state', '材料状态', Object.entries(baseline.states));

const okCount = sourcesList.filter(s => s.status === 'ok').length;
const srcTotal = sourcesList.length;

// Prepare embedded fallback payload so file:// works cleanly offline
const inlinePayload = {
  updated_at: updatedAt,
  updated_at_cst: `${updatedCST} (UTC+8)`,
  grades: baseline.grades,
  states: baseline.states,
  colors: baseline.colors,
  refs: baseline.refs,
  pages: baseline.pages,
  auto_items: autoItems,
  sources: sourcesList,
};

const indexHtml = `<!DOCTYPE html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI 在数学上的突破｜2026 成果索引（自动检索更新版）</title>
<meta name="description" content="自动追踪 OpenAI math、Anthropic formal-math、独立 Lean 复核页与 arXiv 预印本的 AI 数学突破索引，提供 ChatGPT 可直接检索的 JSON / Markdown / OpenAPI 接口。">
<link rel="alternate" type="application/atom+xml" title="AI 数学突破自动检索更新" href="./feed.xml">
<style>
*{box-sizing:border-box}body,h1,h2,h3,h4,p,figure,dl,dd{margin:0}
body{--text:#182b38;--quiet:#4c5c68;--teal:#126458;--brown:#a04b24;--rule:#d7dfde;--ice:#f2f6f5;--wine:#ac2245;--purple:#67428b;--blue:#1b5f8b;font-family:"Noto Sans SC","Microsoft YaHei","Cambria Math",sans-serif;color:var(--text);background:#f5f6f3;line-break:strict;overflow-wrap:break-word}
b,strong{font-weight:700}a{text-decoration:none;color:var(--teal)}a:hover{text-decoration:underline}sup{font-size:.72em;line-height:0}
.mono{font-family:Consolas,monospace;font-weight:bold;letter-spacing:.07em}
.rank{display:flex;align-items:center;justify-content:space-between}.rank span{white-space:nowrap}.rank b{font-family:Arial;font-weight:800;letter-spacing:.02em}
.twins{display:grid;grid-template-columns:1fr 1fr;color:#fff;text-align:center;font-weight:700;font-size:17px;line-height:38px}
.twins div:first-child{background:#105e55}.twins div:last-child{background:#944422}
.hero{display:block;object-fit:cover;object-position:50% 14%;width:100%;height:0;flex:1;min-height:214px}
.g{--ink:#126458;--pale:#eff7f4}.c{--ink:#9a4826;--pale:#fbf3ec}.h{--ink:#644581;--pale:#f5f2f8}.a{--ink:#265b76;--pale:#f1f6fa}.auto{--ink:#0f5c54;--pale:#e8f6f2}.arxiv{--ink:#3c5470;--pale:#f0f4f8}
:root{scroll-behavior:smooth}main{width:min(1180px,94%);margin:0 auto}
.navbar{height:60px;display:flex;justify-content:space-between;align-items:center;gap:13px;font-size:13px}
.navbar .brand{display:flex;align-items:center;gap:12px;font-weight:700}
.brand:before{content:"";display:inline-block;width:24px;height:16px;background:linear-gradient(90deg,#13665b 0 45%,transparent 45% 55%,#a14a24 55% 100%);transform:skewX(-16deg)}
.navbar nav{display:flex;gap:19px}.navbar a{color:#415963}
.heroarea{background:#143541;color:#fff;display:grid;grid-template-columns:1.33fr 1fr;overflow:hidden}
.txt{padding:clamp(22px,3.2vw,48px);display:flex;flex-direction:column;justify-content:center}
.txt .mono{font-size:13px;color:#b2d5ce}.txt h1{font-size:clamp(32px,3.6vw,54px);line-height:1.25;letter-spacing:-.04em;margin:11px 0 15px}
.txt p{max-width:34em;color:#e7efed;line-height:1.85;font-size:15px}.txt strong{color:#f4d698}.art{display:flex;flex-direction:column}
.under{padding:16px 24px 15px;display:flex;align-items:center;justify-content:space-between;background:#fff;border:1px solid #dce4e1;border-top:none;gap:18px}
.under .rank{display:flex;font-size:13px;gap:clamp(15px,2.1vw,34px);white-space:nowrap}.under .rank b{font-size:15px}.under .note{font-size:12.5px;color:var(--quiet)}
.autobar{margin:16px 0 12px;background:#e8f6f2;border-left:4px solid #126458;padding:12px 18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;font-size:13.5px;color:#183d38}
.autobar .dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:#18a06b;flex-shrink:0}
.autobar strong{color:#0d4d44}
.autobar .links{margin-left:auto;display:flex;gap:12px;flex-wrap:wrap;font-size:12.8px}
.autobar .links a{background:#fff;border:1px solid #bdd9d1;padding:3px 9px;border-radius:4px;font-weight:600;color:#125a4f}
.fresh{margin:0 0 24px;background:#fff6e6;display:flex;align-items:center;gap:16px;padding:13px 20px;border-left:4px solid #cc9854;color:#523c24;font-size:14px;line-height:1.7}
.fresh strong{color:#824715;flex-shrink:0}.fresh a{white-space:nowrap;font-weight:600;text-decoration:underline;text-decoration-color:#629488;text-underline-offset:4px}
.fresh button{margin-left:auto;flex-shrink:0;background:#f9e8c6;border:0;color:#663b13;font-weight:600;font-size:13px;padding:7px 13px}
.sectitle{display:flex;align-items:center;justify-content:space-between;margin-bottom:13px}.sectitle h2{font-size:24px;font-weight:700;letter-spacing:-.01em}
.sectitle aside{display:flex;gap:12px;align-items:center}
.sectitle button{border:1px solid #c4d3cf;background:#fff;padding:7px 15px;font-size:13.5px;color:#174a42;font-weight:500}
button,select,input{font:inherit;cursor:pointer;color:#1b313e;border-radius:4px;transition:background .15s}
button:hover{background:#e0eae8!important}input{cursor:text;min-width:0}
input:focus,select:focus,button:focus-visible{outline:3px solid #76b7a8;outline-offset:1px}
.sectitle #csv{background:#155d51;color:white;border-color:#155d51}.sectitle #csv:hover{background:#123d37!important}
.tools{background:#fff;border:1px solid #d5e1dd;padding:17px;display:grid;gap:11px;grid-template-columns:2fr 1fr 1.2fr 1fr 1fr}
.tools>*{height:44px;min-width:0;max-width:100%;border:1px solid #c6d3d0;background:white;padding:0 11px;font-size:14px}
.tools input{padding-left:15px;background-color:#f6faf9}
.jumper{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:13px 0 19px}
.jumper button{padding:5px 11px;font-size:13px;border-radius:22px;border:1px solid #d5e1dd;background:white}
.jumper button.on{color:white;background:var(--teal)!important}.jumper .small{font-size:13px;color:#65757e}
.jumper output{margin-left:auto;color:var(--teal);font-weight:600;font-size:14px}
.guide{margin-bottom:19px;background:#ebefec;padding:10px 16px;font-size:13.5px;line-height:1.8;color:var(--quiet)}
.guide summary{font-weight:600;color:#264953;cursor:pointer}.guide[open] summary{margin-bottom:8px}.guide p{margin-top:6px}.guide a{text-decoration:underline;text-underline-offset:3px}
.chapter{margin-bottom:36px}
.chead{display:grid;grid-template-columns:1fr auto;gap:6px 22px;align-items:center;border-top:3px solid var(--ink);padding:15px 19px 16px;background:var(--pale);border-bottom:1px solid #d3dfdc}
.chead .chlabel{color:var(--ink);font-size:13px;font-weight:700;white-space:pre;letter-spacing:.02em}
.chead h3{font-size:20px;line-height:1.5;grid-column:1;color:#1c3b43}.chead span{grid-column:2;grid-row:1/3;color:var(--ink);font-weight:500;font-size:14px}
.wrap{display:grid;grid-template-columns:1fr 1fr;gap:1px;border:1px solid #dbe3e0;border-top:none;background:#dbe3e0}
.hit{display:flex;flex-direction:column;padding:21px 22px 17px;background:white;min-width:0}
.hit:last-child:nth-child(odd){grid-column:1/-1}
.hit .metaw{display:flex;gap:10px;align-items:center;font-size:13px;color:#526876;flex-wrap:wrap}
.hit .unit{font-weight:700;color:var(--ink)}.hit .dd{margin-left:auto;color:#617480;font-size:12.5px}
.hit h4{font-size:18.5px;line-height:1.5;color:#142e3b;margin:11px 0 7px;letter-spacing:-.015em;display:flex;gap:10px;align-items:baseline}
.hit h4 .lv{font:700 13.5px/1.5 Arial;letter-spacing:.01em;max-width:max-content;padding:0 5px;border-radius:3px;flex-shrink:0}
.hit p{font-size:14.5px;line-height:1.74;color:#3f515e;padding-bottom:15px;max-width:62em}
.hit footer{display:flex;gap:7px 15px;align-items:center;flex-wrap:wrap;margin-top:auto;font-size:12.8px}
.hit footer .state{background:#f1f4f5;color:#375566;padding:3px 8px;border-radius:3px;font-weight:600}
.hit .state.V{background:#e7f6ed;color:#216550}.hit .state.C,.hit .state.R,.hit .state.P{color:#904a12;background:#fff0d9}
.hit footer .badge-auto{background:#e8f6f2;color:#0f5c54;padding:3px 7px;border-radius:3px;font-weight:600;font-size:12px}
.hit footer a:after{content:' ↗';font-size:13px}.hit footer a{font-weight:500}.hit:hover{box-shadow:inset 0 0 0 1px #b4cfc7}
.empty{padding:56px 13px;text-align:center;line-height:2.2;background:#fff}
.final{border-top:1px solid #b6c9c4;padding:27px 4px 39px;font-size:13px;color:#4f646d;line-height:1.85}
.final a{margin-right:17px}.final .jump{float:right;font-weight:bold}.final p{margin-bottom:8px}#tools{scroll-margin-top:14px}
@media(max-width:920px){.under{align-items:flex-start;flex-direction:column;gap:7px}.tools{grid-template-columns:1fr 1fr 1fr 1fr}.tools input{grid-column:1/-1}.jumper output{margin-left:0}.wrap{grid-template-columns:1fr}.autobar .links{margin-left:0}}
@media(max-width:680px){.heroarea{grid-template-columns:1fr}.hero{min-height:unset;height:auto;aspect-ratio:2.45;flex:none}.tools{grid-template-columns:1fr 1fr;padding:11px;gap:8px}.fresh{display:block}.fresh button{margin-left:0;margin-top:8px}}
</style>
</head>
<body>
<main id="top">
  <div class="navbar">
    <div class="brand">数学研究　/　2026 · 自动检索版</div>
    <nav>
      <a href="#tools">条目检索</a>
      <a href="#guide" id="guidelink">读图与接口</a>
      <a href="./updates.md" target="_blank">更新摘要</a>
      <a href="#source">资料来源</a>
    </nav>
  </div>
  <section class="heroarea">
    <div class="txt">
      <div class="mono">AUTO-UPDATED　/　GPT × CLAUDE</div>
      <h1>AI 在数学上的突破</h1>
      <p>基线收录原图 <strong>${baselineItems.length} 条索引</strong>（100 条 + 1 条 12.27 更新），并自动监测公开仓库与复核页，当前共检索新增 <strong>${autoItems.length} 条更新</strong>。同时提供结构化 JSON 与 OpenAPI，方便直接植入 ChatGPT 检索。</p>
    </div>
    <div class="art">
      <img class="hero" src="./hero.jpg" alt="GPT 和 Claude 的人物插画">
      <div class="twins"><div>GPT</div><div>Claude</div></div>
    </div>
  </section>
  <section class="under">
    <div class="rank"><strong>原图影响分级</strong>${Object.entries(baseline.grades).slice(0, 4).map(([g, l]) => `<span style="color:${baseline.colors[g]}"><b>${g}</b> ${l}</span>`).join('')}</div>
    <div class="note">分级表示预期影响，自动检索条目默认标注“未分级”。</div>
  </section>
  <div class="autobar">
    <span class="dot"></span>
    <strong>自动检索已就绪</strong>
    <span id="last-updated">最近检查：${escHtml(updatedCST)} (UTC+8)${srcTotal ? ` · ${okCount}/${srcTotal} 个数据源正常` : ''}</span>
    <span class="links">
      <a href="./latest.json" target="_blank">latest.json</a>
      <a href="./data.json" target="_blank">data.json</a>
      <a href="./updates.md" target="_blank">updates.md</a>
      <a href="./openapi.json" target="_blank">openapi.json</a>
      <a href="./feed.xml" target="_blank">RSS</a>
    </span>
  </div>
  <div class="fresh">
    <strong>12.27　图后更新</strong>
    <span>BSD 从秩等式推进到完整公式。<a target="_blank" rel="noopener noreferrer" href="https://github.com/openai/math/blob/main/lean/docs/387.md">新材料</a>包含首项系数；独立检查在 <a target="_blank" rel="noopener noreferrer" href="https://math.mit.edu/~drew/full-bsd/">核查日志</a>中追踪。</span>
    <button type="button" data-word="BSD">对照阅读</button>
  </div>
  <section id="tools">
    <div class="sectitle">
      <h2>研究条目</h2>
      <aside>
        <button type="button" id="reset">重置筛选</button>
        <button type="button" id="csv">导出 CSV</button>
      </aside>
    </div>
    <div class="tools">
      <input id="q" type="search" autocomplete="off" aria-label="搜索" placeholder="搜索问题、作者、来源或关键词…">
      ${optsHtml}
    </div>
    <div class="jumper">
      <span class="small">快速查看</span>
      <button data-block="auto">自动新增</button>
      <button data-block="arxiv">arXiv 预印本</button>
      <button data-word="黎曼">黎曼猜想</button>
      <button data-word="BSD">BSD</button>
      <button data-f="流体力学">流体力学</button>
      <button data-f="计算复杂性">计算复杂性</button>
      <button data-block="a">其他六类</button>
      <button data-block="extra">原图补记</button>
      <output id="count" aria-live="polite"></output>
    </div>
  </section>
  <details class="guide" id="guide">
    <summary>怎样植入 ChatGPT？以及如何区分原图分级与自动检索条目？</summary>
    <p><b>植入 ChatGPT：</b>把本网址的 <code>/updates.md</code> 或 <code>/latest.json</code> 链接直接发给 ChatGPT 即可检索最新进展；或者在 Custom GPT 的 Actions 中导入 <code>/openapi.json</code>，让模型直接调用 <code>getLatestUpdates</code> 和 <code>getFullIndex</code>。</p>
    <p><b>监控数据源：</b>OpenAI <code>openai/math</code>、<code>openai/ten-proofs</code>、<code>openai/NavierStokesAndEuler</code>、Anthropic <code>anthropics/formal-math</code>、Andrew Sutherland 独立复核索引（<code>math.mit.edu/~drew/</code>）以及 arXiv 形式化数学预印本。</p>
    <p><b>说明：</b>自动检索到的官方仓库新提交/新目录标为“自动新增”，arXiv 预印本单独归为“arXiv 预印本”补充区，不混入原图 100 条基线计数。</p>
  </details>
  <div id="results"></div>
  <div id="source" class="final">
    <a class="jump" href="#top">回到顶部 ↑</a>
    <p>原图基线：2026.12.20《人工智能数学成果 · Lean 首发对照》与 2026.12.27 核对。自动检索接口：<code>data.json</code> / <code>latest.json</code> / <code>updates.md</code> / <code>openapi.json</code> / <code>llms.txt</code>。</p>
    <a target="_blank" rel="noopener noreferrer" href="https://github.com/openai/math">OpenAI 数学库</a>
    <a target="_blank" rel="noopener noreferrer" href="https://github.com/anthropics/formal-math">Anthropic 形式化项目</a>
    <a target="_blank" rel="noopener noreferrer" href="https://math.mit.edu/~drew/">Andrew Sutherland 核查索引</a>
    <a target="_blank" rel="noopener noreferrer" href="https://www.claymath.org/news/millennium-prize-problems-update-2/">克雷研究所说明</a>
  </div>
</main>
<script>
const BOOTSTRAP = ${JSON.stringify(inlinePayload).replace(/<\//g, '<\\/')};
const $=id=>document.getElementById(id),ctls=['q','team','field','rank','state'];
let DATA=BOOTSTRAP,blk='',show=[];
const esc=s=>String(s||'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const rich=s=>esc(s).replace(/\\^(\\d+\\.\\d+)/g,'<sup>$1</sup>');

function buildGroups(){
  const groups=[];
  const officialAuto=(DATA.auto_items||[]).filter(i=>!i.supplementary);
  const arxivAuto=(DATA.auto_items||[]).filter(i=>i.supplementary);
  if(officialAuto.length){
    groups.push({key:'auto',tag:'AUTO   /   官方仓库与复核页',title:'自动检索新增：最新 AI 数学动态',entries:officialAuto});
  }
  if(arxivAuto.length){
    groups.push({key:'arxiv',tag:'ARXIV   /   补充监测',title:'自动检索：arXiv 形式化数学预印本',entries:arxivAuto});
  }
  for(const p of (DATA.pages||[])){
    groups.push({key:p.key,tag:p.tag,title:p.title,entries:p.entries});
  }
  return groups;
}

function getLinks(i){
  if(!i.links||!i.links.length)return [];
  if(typeof i.links[0]==='string'){
    return i.links.map(k=>({label:DATA.refs[k]?.[0]||k,url:DATA.refs[k]?.[1]||''})).filter(l=>l.url);
  }
  return i.links;
}

function hit(i){
  const col=(DATA.colors||{})[i.grade]||'#526170';
  const n=String(i.num||'').padStart(3,'0');
  const unitCls=i.team==='GPT'?'g':i.team==='Claude'?'c':i.team==='arXiv'?'arxiv':'auto';
  const badge=i.auto_fetched?'自动检索':i.block==='new'?'图后更新':i.block==='extra'?'首发外补记':'#'+n;
  const links=getLinks(i).map(l=>'<a rel="noopener noreferrer" target="_blank" href="'+esc(l.url)+'">'+esc(l.label)+'</a>').join('');
  return '<article class="hit" id="item-'+esc(i.id||n)+'">'+
    '<div class="metaw"><span class="unit '+unitCls+'">'+esc(i.team)+'</span><span>'+esc(i.date==='未标日'?'原图未标月日':i.date)+'</span><span>·</span><span>'+esc(i.field)+'</span><span class="dd">'+esc(badge)+'</span></div>'+
    '<h4 style="color:'+col+'">'+(i.grade==='—'?'':'<span class="lv" title="'+esc(DATA.grades[i.grade]||i.grade)+'" style="background:'+col+'12">'+esc(i.grade)+'</span>')+'<span>'+rich(i.title)+'</span></h4>'+
    '<p>'+rich(i.desc)+'</p>'+
    '<footer>'+(i.auto_fetched?'<span class="badge-auto">'+esc(i.source_label||'自动更新')+'</span>':'')+'<span class="state '+esc(i.state)+'">'+esc((DATA.states||{})[i.state]||i.state)+'</span>'+links+'</footer>'+
  '</article>';
}

function render(){
  const s=$('q').value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  let n=0,total=0,h='';show=[];
  const groups=buildGroups();
  for(const p of groups){
    total+=p.entries.length;
    const matches=p.entries.filter(i=>{
      const effBlock=i.auto_fetched?(i.supplementary?'arxiv':'auto'):i.block;
      if(blk && effBlock!==blk)return false;
      if(!ctls.slice(1).every(k=>!$(k).value||i[k==='rank'?'grade':k]===$(k).value))return false;
      const hay=[i.team,i.title,i.desc,i.field,i.alias||'',i.date,p.tag,i.grade,i.source_label||'',(DATA.states||{})[i.state]||'',...getLinks(i).map(l=>l.label)].join(' ').toLowerCase();
      return s.every(q=>hay.includes(q));
    });
    if(!matches.length)continue;
    show.push(...matches);n+=matches.length;
    let title=p.title,tag=p.tag;
    if(matches.every(i=>i.block==='extra')){title='原图补记：不计入 Lean 首发';tag='05 月  /  07 月'}
    if(matches.every(i=>i.block==='new')){title='图后更新：完整 BSD 公式';tag='GPT   /   12 月 27 日'}
    h+='<section class="chapter '+p.key+'"><div class="chead"><div class="chlabel">'+esc(tag)+'</div><h3>'+esc(title)+'</h3><span>'+matches.length+' 条</span></div><div class="wrap">'+matches.map(hit).join('')+'</div></section>';
  }
  $('count').textContent=n+' / '+total+' 条';
  $('csv').disabled=!n;
  $('results').innerHTML=h||'<div class="empty"><b>没有找到匹配的条目</b><br>可以更换关键词，或点击“重置筛选”。</div>';
  document.querySelectorAll('.jumper button').forEach(b=>b.classList.toggle('on',!!((b.dataset.word&&b.dataset.word===$('q').value)||(b.dataset.f&&b.dataset.f===$('field').value)||(blk&&b.dataset.block===blk))));
}

function clear(){blk='';ctls.forEach(k=>$(k).value='')}
ctls.forEach(k=>$(k).addEventListener(k==='q'?'input':'change',()=>{blk='';render()}));
$('reset').onclick=()=>{clear();render()};
$('guidelink').onclick=()=>$('guide').open=true;
document.querySelectorAll('button[data-word],button[data-f],button[data-block]').forEach(b=>b.onclick=()=>{
  const tog=b.classList.contains('on');clear();
  if(!tog){blk=b.dataset.block||'';$('q').value=b.dataset.word||'';$('field').value=b.dataset.f||'';}
  render();$('tools').scrollIntoView({block:'start'});
});
$('csv').onclick=()=>{
  const rows=[['编号','团队','日期','领域','影响等级','材料状态','题目','结论及范围','来源一','来源二','来源三'],...show.map(i=>[i.num||i.id,i.team,i.date,i.field,i.grade,(DATA.states||{})[i.state]||i.state,i.title,i.desc,...[0,1,2].map(j=>getLinks(i)[j]?.url||'')])];
  const data='\\uFEFF'+rows.map(r=>r.map(c=>'"'+String(c||'').replaceAll('"','""')+'"').join(',')).join('\\r\\n');
  const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8;'})),a=document.createElement('a');
  a.href=url;a.download='AI数学突破-'+show.length+'条.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),8000);
};
render();
// Optionally refresh from ./data.json when served over HTTP(S)
if(location.protocol.startsWith('http')){
  fetch('./latest.json?ts='+Date.now()).then(r=>r.ok?r.json():null).then(latest=>{
    if(latest && latest.updated_at && latest.updated_at!==DATA.updated_at){
      const el=$('last-updated');
      if(el) el.textContent='最近检查：'+latest.updated_at_cst+'（检测到新数据，刷新查看）';
    }
  }).catch(()=>{});
}
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(distDir, 'index.html'), indexHtml, 'utf8');
console.log(`Built dist/ successfully!`);
console.log(`- index.html (${Math.round(Buffer.byteLength(indexHtml) / 1024)} KB)`);
console.log(`- data.json (${allItems.length} total: ${baselineItems.length} baseline + ${autoItems.length} auto)`);
console.log(`- latest.json (${latestItems.length} items)`);
console.log(`- updates.md, llms.txt, feed.xml, openapi.json`);
