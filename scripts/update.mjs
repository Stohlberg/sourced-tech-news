// Job (wakes hourly, runs when due per config.json): read trusted feeds, analyse a few new articles with a free LLM, write docs/data/news.json.
// Env: GROQ_API_KEY and/or MISTRAL_API_KEY. Optional: MAX_ANALYZE (overrides config.json storiesPerRun), MOCK_LLM=1, FIXTURES_DIR.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchFeed, parseFeed } from './lib/feeds.mjs';
import { providersFromEnv, completeJSON } from './lib/llm.mjs';
import { buildMessages, normalise } from './lib/analyze.mjs';
import { loadConfig, intervalHours, isDue } from './lib/schedule.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT_FILE || join(ROOT, 'docs/data/news.json');
const MAX_AGE_H = Number(process.env.MAX_AGE_HOURS || 72);
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 7);
const MAX_ITEMS = 400;
const PAUSE_MS = Number(process.env.PAUSE_MS ?? 25000); // keeps Groq free tier under 8K tokens/min
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function readJSON(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

async function loadItems(source) {
  if (process.env.FIXTURES_DIR) {
    const xml = await readFile(join(process.env.FIXTURES_DIR, `${source.id}.xml`), 'utf8').catch(() => null);
    return xml ? parseFeed(xml, source) : [];
  }
  return fetchFeed(source);
}

function mockAnalysis(item) {
  const t = item.originalTitle;
  return {
    isTech: !/diet|fogyókúra/i.test(t),
    topic: 'ai',
    title: { en: t, hu: `${t} (HU)` },
    lede: { en: `Mock lede for: ${t}`, hu: `Teszt bevezető: ${t}` },
    facts: { en: ['Fact one.', 'Fact two.'], hu: ['Első tény.', 'Második tény.'] },
    brief: { en: ['Point one.', 'Point two.', 'Point three.'], hu: ['Első pont.', 'Második pont.', 'Harmadik pont.'] },
    effects: [
      { area: { en: 'Tech industry', hu: 'Techipar' }, text: { en: 'Effect.', hu: 'Hatás.' }, when: 'short', confidence: 'likely' },
      { area: { en: 'Users', hu: 'Felhasználók' }, text: { en: 'Effect.', hu: 'Hatás.' }, when: 'months', confidence: 'possible' },
    ],
    basis: { en: 'Mock basis', hu: 'Teszt alap' },
  };
}

/** Pick unanalysed items, newest first, one per source per round so no outlet dominates. */
function pickForAnalysis(items, n) {
  // Items still in a live feed carry their text; analyse those first.
  const pending = items
    .filter((i) => !i.analysis && !i.failed)
    .sort((a, b) => (Number(!!b.text) - Number(!!a.text)) || (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  const bySource = new Map();
  for (const it of pending) {
    if (!bySource.has(it.sourceId)) bySource.set(it.sourceId, []);
    bySource.get(it.sourceId).push(it);
  }
  const picked = [];
  while (picked.length < n && [...bySource.values()].some((q) => q.length)) {
    for (const q of bySource.values()) {
      if (q.length && picked.length < n) picked.push(q.shift());
    }
  }
  return picked;
}

async function main() {
  const { sources } = await readJSON(join(ROOT, 'sources.json'), { sources: [] });
  const active = sources.filter((s) => s.enabled !== false);
  const prev = await readJSON(OUT, { items: [] });
  const cfg = await loadConfig(join(ROOT, 'config.json'));
  if (process.env.GITHUB_EVENT_NAME === 'schedule' && !isDue(prev.generatedAt, cfg.updatesPerDay)) {
    log(`Not due yet (${cfg.updatesPerDay} updates/day, last ${prev.generatedAt}). Nothing to do.`);
    return;
  }
  const maxAnalyze = Number(process.env.MAX_ANALYZE) || cfg.storiesPerRun;
  const byId = new Map(prev.items.map((i) => [i.id, i]));
  const health = {};
  const now = Date.now();

  // 1. Read feeds
  for (const src of active) {
    try {
      const items = await loadItems(src);
      let fresh = 0;
      for (const it of items) {
        const age = it.publishedAt ? (now - Date.parse(it.publishedAt)) / 36e5 : 0;
        if (age > MAX_AGE_H) continue;
        const known = byId.get(it.id);
        if (!known) {
          byId.set(it.id, { ...it, country: src.country, lang: src.lang, fetchedAt: new Date(now).toISOString() });
          fresh++;
        } else if (!known.analysis) {
          known.text = it.text; // text is never stored in news.json, so refresh it from the live feed
        }
      }
      health[src.id] = { ok: true, items: items.length, new: fresh };
      log(`✓ ${src.name}: ${items.length} items, ${fresh} new`);
    } catch (e) {
      health[src.id] = { ok: false, error: String(e.message || e).slice(0, 120) };
      log(`✗ ${src.name}: ${e.message}`);
    }
  }

  // 2. Analyse a few new ones
  let items = [...byId.values()];
  const providers = providersFromEnv();
  const useMock = process.env.MOCK_LLM === '1';
  if (!useMock && providers.length === 0) log('! No GROQ_API_KEY, GEMINI_API_KEY or MISTRAL_API_KEY set: skipping analysis.');
  else {
    const todo = pickForAnalysis(items, maxAnalyze);
    for (const [i, it] of todo.entries()) {
      const src = sources.find((s) => s.id === it.sourceId);
      try {
        let json, provider;
        if (useMock) { json = mockAnalysis(it); provider = 'mock'; }
        else ({ json, provider } = await completeJSON(providers, buildMessages(it, src), log));
        const a = normalise(json);
        it.analysis = { ...a, provider, at: new Date().toISOString() };
        it.hidden = !a.isTech;
        log(`  analysed (${provider}): ${it.originalTitle.slice(0, 70)}${it.hidden ? '  [not tech, hidden]' : ''}`);
      } catch (e) {
        it.attempts = (it.attempts || 0) + 1;
        if (it.attempts >= 3) it.failed = true;
        log(`  analysis failed: ${e.message}`);
      }
      if (!useMock && i < todo.length - 1) await sleep(PAUSE_MS);
    }
  }

  // 3. Prune and write
  const cutoff = now - KEEP_DAYS * 864e5;
  items = items
    .filter((i) => Date.parse(i.publishedAt || i.fetchedAt) >= cutoff)
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
    .slice(0, MAX_ITEMS)
    .map(({ text, ...rest }) => rest); // never publish the outlet's text, only our own analysis

  const out = {
    generatedAt: new Date(now).toISOString(),
    schedule: { updatesPerDay: cfg.updatesPerDay, storiesPerRun: maxAnalyze, intervalHours: intervalHours(cfg.updatesPerDay) },
    sources: sources.map(({ feed, urlInclude, ...pub }) => ({ ...pub, health: health[pub.id] || null })),
    items,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 1));
  const analysed = items.filter((i) => i.analysis && !i.hidden).length;
  log(`Wrote ${items.length} items (${analysed} analysed) to ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
