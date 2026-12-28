import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.resolve(__dirname, '..');
const sourceHtmlPath = process.env.SOURCE_HTML || path.resolve(siteDir, '..', 'output', 'AI数学突破-检索版.html');
const dataDir = path.join(siteDir, 'data');
const assetsDir = path.join(siteDir, 'assets');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });

if (!fs.existsSync(sourceHtmlPath)) {
  console.error(`Source HTML not found: ${sourceHtmlPath}`);
  process.exit(1);
}

const html = fs.readFileSync(sourceHtmlPath, 'utf8');

// Extract embedded data script
const dataMatch = html.match(/<script>(const refs=[\s\S]*?);\s*\r?\n/);
if (!dataMatch) {
  console.error('Could not locate embedded data object in source HTML.');
  process.exit(1);
}

const dataFn = new Function(`${dataMatch[1]}; return { refs, pages, grades, states, colors };`);
const { refs, pages, grades, states, colors } = dataFn();

// Extract embedded hero image to assets/hero.jpg so index.html stays lightweight and cacheable
const heroMatch = html.match(/src="data:image\/jpeg;base64,([^"]+)"/);
if (heroMatch) {
  fs.writeFileSync(path.join(assetsDir, 'hero.jpg'), Buffer.from(heroMatch[1], 'base64'));
  console.log(`Extracted hero image -> assets/hero.jpg (${Math.round(heroMatch[1].length * 0.75 / 1024)} KB)`);
}

// Normalize baseline entries
const totalEntries = pages.reduce((sum, p) => sum + p.entries.length, 0);
const baseline = {
  schema_version: '1.0',
  title: 'AI 在数学上的突破｜2026 年 GPT 与 Claude 成果索引',
  baseline_date: '2026-12-27',
  original_poster_date: '2026-12-20',
  total_baseline_entries: totalEntries,
  grades,
  states,
  colors,
  refs,
  pages,
};

fs.writeFileSync(path.join(dataDir, 'baseline.json'), JSON.stringify(baseline, null, 2), 'utf8');
console.log(`Extracted baseline -> data/baseline.json (${pages.length} chapters, ${totalEntries} entries, ${Object.keys(refs).length} refs)`);

// Initialize updates.json if not present
const updatesPath = path.join(dataDir, 'updates.json');
if (!fs.existsSync(updatesPath)) {
  fs.writeFileSync(updatesPath, JSON.stringify({ updated_at: null, items: [] }, null, 2), 'utf8');
  console.log('Initialized data/updates.json');
}

// Initialize sources-state.json if not present
const statePath = path.join(dataDir, 'sources-state.json');
if (!fs.existsSync(statePath)) {
  fs.writeFileSync(statePath, JSON.stringify({ last_run: null, sources: {} }, null, 2), 'utf8');
  console.log('Initialized data/sources-state.json');
}
