import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(__dirname, '..');
const dataDir = path.join(siteDir, 'data');

const dryRun = process.argv.includes('--dry-run');
const UA = 'ai-math-breakthroughs-tracker/1.0 (https://github.com/)';
const GH_HEADERS = {
  'User-Agent': UA,
  'Accept': 'application/vnd.github+json',
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

const baseline = JSON.parse(fs.readFileSync(path.join(dataDir, 'baseline.json'), 'utf8'));
const updatesPath = path.join(dataDir, 'updates.json');
const statePath = path.join(dataDir, 'sources-state.json');
const updatesDoc = fs.existsSync(updatesPath)
  ? JSON.parse(fs.readFileSync(updatesPath, 'utf8'))
  : { updated_at: null, items: [] };
const stateDoc = fs.existsSync(statePath)
  ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
  : { last_run: null, sources: {} };

// Build a set of known URLs and IDs for deduplication
const knownIds = new Set(updatesDoc.items.map(i => i.id));
const knownUrls = new Set();
for (const [, url] of Object.values(baseline.refs || {})) {
  if (url) knownUrls.add(normalizeUrl(url));
}
for (const item of updatesDoc.items) {
  for (const l of item.links || []) {
    if (l.url) knownUrls.add(normalizeUrl(l.url));
  }
}

function normalizeUrl(u) {
  return String(u || '').trim().replace(/\/+$/, '').toLowerCase();
}

function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s, n = 260) {
  const t = stripHtml(s);
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function formatDateShort(iso) {
  if (!iso) return '近期';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${mm}.${dd}`;
}

async function fetchJson(url, headers = GH_HEADERS) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchText(url, headers = { 'User-Agent': UA }) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

const newItems = [];
const sourceStatus = {};

function addItem(item) {
  if (knownIds.has(item.id)) return false;
  knownIds.add(item.id);
  for (const l of item.links || []) {
    if (l.url) knownUrls.add(normalizeUrl(l.url));
  }
  newItems.push(item);
  return true;
}

// 1. OpenAI math repository: history.md + commits
async function checkOpenAIMath() {
  const key = 'openai-math';
  try {
    const [commits, historyMd] = await Promise.all([
      fetchJson('https://api.github.com/repos/openai/math/commits?per_page=10'),
      fetchText('https://raw.githubusercontent.com/openai/math/main/history.md'),
    ]);

    let added = 0;
    const latestSha = commits[0]?.sha || null;
    const latestDate = commits[0]?.commit?.committer?.date || null;

    // Parse sections from history.md: ## Month DD, YYYY
    const sections = historyMd.split(/^##\s+/m).slice(1);
    for (const sec of sections.slice(0, 8)) {
      const lines = sec.split('\n');
      const heading = lines[0].trim();
      const body = lines.slice(1).join('\n').trim();
      const parsedDate = new Date(heading);
      const isoDate = Number.isNaN(parsedDate.getTime()) ? (latestDate || new Date().toISOString()) : parsedDate.toISOString();

      // Skip entries on or before the baseline cutoff (2026-12-25 family 387 is already item #50)
      if (!Number.isNaN(parsedDate.getTime()) && parsedDate <= new Date('2026-12-25T23:59:59Z')) {
        continue;
      }

      const id = `openai-math-history-${isoDate.slice(0, 10)}`;
      const familyMatch = body.match(/family\s+(\d+)/i);
      const familyUrl = familyMatch
        ? `https://github.com/openai/math/blob/main/lean/docs/${familyMatch[1].padStart(3, '0')}.md`
        : 'https://github.com/openai/math/blob/main/history.md';

      if (addItem({
        id,
        source: key,
        source_label: 'OpenAI 数学库',
        team: 'GPT',
        date: formatDateShort(isoDate),
        published_at: isoDate,
        field: '自动检索更新',
        grade: '—',
        state: 'L',
        title: `OpenAI math 更新：${heading}`,
        desc: truncate(body.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'), 300),
        links: [
          { label: familyMatch ? `项目 ${familyMatch[1]}` : '更新日志', url: familyUrl },
          { label: 'history.md', url: 'https://github.com/openai/math/blob/main/history.md' },
        ],
        auto_fetched: true,
      })) {
        added++;
      }
    }

    // Also catch merge commits newer than baseline commit date (2026-12-27T07:10:00Z)
    const baselineCutoff = new Date('2026-12-27T07:15:00Z');
    for (const c of commits) {
      const cDate = new Date(c.commit.committer.date);
      if (cDate <= baselineCutoff) continue;
      const msg = c.commit.message.split('\n')[0].trim();
      if (/^update readme/i.test(msg)) continue;
      const id = `openai-math-commit-${c.sha.slice(0, 10)}`;
      if (addItem({
        id,
        source: key,
        source_label: 'OpenAI 数学库',
        team: 'GPT',
        date: formatDateShort(c.commit.committer.date),
        published_at: c.commit.committer.date,
        field: '仓库新提交',
        grade: '—',
        state: 'L',
        title: `openai/math 新提交：${truncate(msg, 90)}`,
        desc: truncate(c.commit.message, 260),
        links: [{ label: `提交 ${c.sha.slice(0, 7)}`, url: c.html_url }],
        auto_fetched: true,
      })) {
        added++;
      }
    }

    sourceStatus[key] = {
      name: 'OpenAI math 仓库',
      url: 'https://github.com/openai/math',
      status: 'ok',
      latest_ref: latestSha?.slice(0, 7) || null,
      latest_date: latestDate,
      added,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    sourceStatus[key] = { name: 'OpenAI math 仓库', url: 'https://github.com/openai/math', status: 'error', error: err.message, checked_at: new Date().toISOString() };
  }
}

// 2. Anthropic formal-math repository commits
async function checkAnthropicFormalMath() {
  const key = 'anthropics-formal-math';
  try {
    const commits = await fetchJson('https://api.github.com/repos/anthropics/formal-math/commits?per_page=15');
    let added = 0;
    const latestSha = commits[0]?.sha || null;
    const latestDate = commits[0]?.commit?.committer?.date || null;

    // Prefer merge PR commits to avoid duplicating the same PR's inner commits
    const cutoff = new Date('2026-11-29T00:00:00Z');
    for (const c of commits) {
      const cDate = new Date(c.commit.committer.date);
      if (cDate < cutoff) continue;
      const msg = c.commit.message.split('\n')[0].trim();
      // Skip ISP commit already in baseline (#61)
      if (/isp-hilbert-spaces/i.test(msg)) continue;
      if (!/^Merge pull request #\d+/i.test(msg)) continue;

      const id = `anthropic-fm-${c.sha.slice(0, 10)}`;
      if (addItem({
        id,
        source: key,
        source_label: 'Anthropic 形式化库',
        team: 'Claude',
        date: formatDateShort(c.commit.committer.date),
        published_at: c.commit.committer.date,
        field: '形式化数学',
        grade: '—',
        state: 'L',
        title: `anthropics/formal-math：${truncate(msg.replace(/^Merge pull request #\d+ from anthropics\//i, ''), 90)}`,
        desc: truncate(c.commit.message, 260),
        links: [
          { label: `提交 ${c.sha.slice(0, 7)}`, url: c.html_url },
          { label: 'Anthropic 仓库', url: 'https://github.com/anthropics/formal-math' },
        ],
        auto_fetched: true,
      })) {
        added++;
      }
    }

    sourceStatus[key] = {
      name: 'Anthropic formal-math 仓库',
      url: 'https://github.com/anthropics/formal-math',
      status: 'ok',
      latest_ref: latestSha?.slice(0, 7) || null,
      latest_date: latestDate,
      added,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    sourceStatus[key] = { name: 'Anthropic formal-math 仓库', url: 'https://github.com/anthropics/formal-math', status: 'error', error: err.message, checked_at: new Date().toISOString() };
  }
}

// 3. Companion OpenAI repositories (ten-proofs & NavierStokesAndEuler)
async function checkCompanionRepo(repo, label) {
  const key = repo.replace('/', '-');
  try {
    const commits = await fetchJson(`https://api.github.com/repos/${repo}/commits?per_page=5`);
    let added = 0;
    const latestSha = commits[0]?.sha || null;
    const latestDate = commits[0]?.commit?.committer?.date || null;
    const cutoff = new Date('2026-12-27T00:00:00Z');

    for (const c of commits) {
      if (new Date(c.commit.committer.date) <= cutoff) continue;
      const msg = c.commit.message.split('\n')[0].trim();
      const id = `${key}-${c.sha.slice(0, 10)}`;
      if (addItem({
        id,
        source: key,
        source_label: label,
        team: 'GPT',
        date: formatDateShort(c.commit.committer.date),
        published_at: c.commit.committer.date,
        field: '配套仓库更新',
        grade: '—',
        state: 'L',
        title: `${repo}：${truncate(msg, 90)}`,
        desc: truncate(c.commit.message, 260),
        links: [{ label: `提交 ${c.sha.slice(0, 7)}`, url: c.html_url }],
        auto_fetched: true,
      })) {
        added++;
      }
    }

    sourceStatus[key] = {
      name: label,
      url: `https://github.com/${repo}`,
      status: 'ok',
      latest_ref: latestSha?.slice(0, 7) || null,
      latest_date: latestDate,
      added,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    sourceStatus[key] = { name: label, url: `https://github.com/${repo}`, status: 'error', error: err.message, checked_at: new Date().toISOString() };
  }
}

// 4. Andrew Sutherland's independent verification index (math.mit.edu/~drew/)
async function checkDrewIndex() {
  const key = 'mit-drew-index';
  try {
    const html = await fetchText('https://math.mit.edu/~drew/');
    const found = [...new Set(
      [...html.matchAll(/href="([a-z0-9][a-z0-9-]*\/)"/gi)].map(m => m[1].replace(/\/$/, ''))
    )];
    const prevKnown = new Set(stateDoc.sources[key]?.dirs || [
      'abc-lean', 'beal', 'flt', 'alpoge-anon-claude', 'abc', 'leopoldt',
      'schanuel', 'vojta', 'zilber-pink', 'erh', 'exotic4sphere', 'shortgrh',
      'grh', 'openai-bsd', 'full-bsd',
    ]);
    let added = 0;

    for (const dir of found) {
      if (prevKnown.has(dir)) continue;
      const url = `https://math.mit.edu/~drew/${dir}/`;
      const id = `mit-drew-${dir}`;
      if (addItem({
        id,
        source: key,
        source_label: 'Andrew Sutherland 核查页',
        team: '复核',
        date: formatDateShort(new Date().toISOString()),
        published_at: new Date().toISOString(),
        field: '独立复核',
        grade: '—',
        state: 'R',
        title: `新增独立复核目录：${dir}`,
        desc: `Andrew Sutherland 的 Lean 独立复核索引新增了 ${dir}/ 页面，可打开查看验证状态与日志。`,
        links: [{ label: '复核记录', url }],
        auto_fetched: true,
      })) {
        added++;
      }
    }

    sourceStatus[key] = {
      name: 'Andrew Sutherland 核查索引',
      url: 'https://math.mit.edu/~drew/',
      status: 'ok',
      dirs: [...new Set([...prevKnown, ...found])],
      latest_ref: `${found.length} dirs`,
      latest_date: new Date().toISOString(),
      added,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    sourceStatus[key] = { name: 'Andrew Sutherland 核查索引', url: 'https://math.mit.edu/~drew/', status: 'error', error: err.message, checked_at: new Date().toISOString() };
  }
}

// 5. arXiv recent AI/Lean mathematics preprints (supplementary feed)
async function checkArxiv() {
  const key = 'arxiv-ai-math';
  try {
    const query = encodeURIComponent('cat:math.* AND (ti:"Lean" OR abs:"Lean 4" OR abs:"formalized" OR abs:"formal proof" OR abs:"theorem proving" OR abs:"machine-checked")');
    const xml = await fetchText(`https://export.arxiv.org/api/query?search_query=${query}&sortBy=submittedDate&sortOrder=descending&max_results=12`);
    const entries = xml.split('<entry>').slice(1);
    let added = 0;
    let latestDate = null;

    for (const raw of entries) {
      const idMatch = raw.match(/<id>([^<]+)<\/id>/);
      const titleMatch = raw.match(/<title>([\s\S]*?)<\/title>/);
      const summaryMatch = raw.match(/<summary>([\s\S]*?)<\/summary>/);
      const pubMatch = raw.match(/<published>([^<]+)<\/published>/);
      if (!idMatch || !titleMatch) continue;

      const cleanTitle = stripHtml(titleMatch[1]);
      const cleanSummary = stripHtml(summaryMatch?.[1] || '');
      if (!/\b(lean\s*4?|formaliz\w*|formal proof|machine[- ]checked|theorem prov\w*|isabelle|coq|rocq|mathlib|openai|claude|anthropic|llm)\b/i.test(`${cleanTitle} ${cleanSummary}`)) {
        continue;
      }

      const arxivUrl = idMatch[1].trim().replace('http://', 'https://');
      const arxivId = arxivUrl.split('/abs/')[1]?.replace(/v\d+$/, '') || arxivUrl;
      const published = pubMatch?.[1]?.trim() || new Date().toISOString();
      if (!latestDate || published > latestDate) latestDate = published;

      const id = `arxiv-${arxivId}`;
      if (knownUrls.has(normalizeUrl(arxivUrl))) continue;

      if (addItem({
        id,
        source: key,
        source_label: 'arXiv 预印本',
        team: 'arXiv',
        date: formatDateShort(published),
        published_at: published,
        field: '形式化 / 预印本',
        grade: '—',
        state: 'P',
        title: truncate(titleMatch[1], 140),
        desc: truncate(summaryMatch?.[1] || '', 260),
        links: [{ label: `arXiv:${arxivId}`, url: arxivUrl }],
        auto_fetched: true,
        supplementary: true,
      })) {
        added++;
      }
    }

    sourceStatus[key] = {
      name: 'arXiv 形式化数学预印本',
      url: 'https://arxiv.org/list/math/recent',
      status: 'ok',
      latest_ref: `${entries.length} scanned`,
      latest_date: latestDate,
      added,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    sourceStatus[key] = { name: 'arXiv 形式化数学预印本', url: 'https://arxiv.org/list/math/recent', status: 'error', error: err.message, checked_at: new Date().toISOString() };
  }
}

await Promise.all([
  checkOpenAIMath(),
  checkAnthropicFormalMath(),
  checkCompanionRepo('openai/ten-proofs', 'OpenAI ten-proofs'),
  checkCompanionRepo('openai/NavierStokesAndEuler', 'OpenAI NavierStokesAndEuler'),
  checkDrewIndex(),
  checkArxiv(),
]);

const nowIso = new Date().toISOString();
const merged = [...newItems, ...updatesDoc.items]
  .sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));

const nextUpdates = { updated_at: nowIso, total: merged.length, items: merged };
const nextState = { last_run: nowIso, sources: sourceStatus };

if (!dryRun) {
  fs.writeFileSync(updatesPath, JSON.stringify(nextUpdates, null, 2), 'utf8');
  fs.writeFileSync(statePath, JSON.stringify(nextState, null, 2), 'utf8');
}

console.log(`=== Auto-update summary (${dryRun ? 'DRY RUN' : 'SAVED'}) ===`);
console.log(`Time: ${nowIso}`);
console.log(`New items found: ${newItems.length} (total tracked auto-updates: ${merged.length})`);
for (const [k, s] of Object.entries(sourceStatus)) {
  console.log(`- [${s.status}] ${k}: ${s.status === 'ok' ? `+${s.added} (${s.latest_ref || '-'})` : s.error}`);
}
