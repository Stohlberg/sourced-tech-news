// Offline test: builds fake feeds (RSS 2.0, Atom, hvg's "Z" dates, Telex section filter),
// runs the pipeline with a mock LLM, and checks the output. Usage: npm test
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { normalise } from '../lib/analyze.mjs';
import { extractJSON } from '../lib/llm.mjs';
import { isDue, intervalHours } from '../lib/schedule.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = await mkdtemp(join(tmpdir(), 'sourced-'));
const h = (n) => new Date(Date.now() - n * 36e5);
const rfc = (d) => d.toUTCString();

const rss = (items) => `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>T</title>
${items.map((i) => `<item><title><![CDATA[${i.t}]]></title><link>${i.l}</link><pubDate>${i.d}</pubDate><description><![CDATA[<p>${i.b}</p>]]></description></item>`).join('')}
</channel></rss>`;

await writeFile(join(dir, 'ars.xml'), rss([
  { t: 'Chip maker starts 2 nm production', l: 'https://arstechnica.com/a1', d: rfc(h(1)), b: 'The company said volume production began this week.' },
  { t: 'Old story', l: 'https://arstechnica.com/old', d: rfc(h(200)), b: 'Too old.' },
]));
await writeFile(join(dir, 'hvg.xml'), rss([
  { t: 'Új MI-adatközpont', l: 'https://hvg.hu/tudomany/x1', d: rfc(h(2)).replace('GMT', 'Z'), b: 'Szöveg &amp; adat.' },
  { t: 'Fogyókúra tippek', l: 'https://hvg.hu/tudomany/x2', d: rfc(h(3)).replace('GMT', 'Z'), b: 'Nem tech.' },
]));
await writeFile(join(dir, 'telex.xml'), rss([
  { t: 'Belföldi hír', l: 'https://telex.hu/belfold/2026/12/03/a', d: rfc(h(1)), b: 'Politika.' },
  { t: 'Vulkán emelkedik', l: 'https://telex.hu/techtud/2026/12/03/b', d: rfc(h(1)), b: 'Tudomány.' },
]));
await writeFile(join(dir, 'heise.xml'), `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>heise</title>
<entry><title>Neue Wi-Fi Regeln</title><link rel="alternate" href="https://www.heise.de/news/x"/><published>${h(4).toISOString()}</published><summary>Die Bundesnetzagentur öffnet das Band.</summary></entry></feed>`);

const out = join(dir, 'news.json');
const env = { ...process.env, FIXTURES_DIR: dir, MOCK_LLM: '1', OUT_FILE: out, MAX_ANALYZE: '10' };
execFileSync('node', [join(ROOT, 'scripts/update.mjs')], { env, stdio: 'inherit' });
const data = JSON.parse(await readFile(out, 'utf8'));

const urls = data.items.map((i) => i.url);
assert.ok(urls.includes('https://arstechnica.com/a1'), 'recent RSS item kept');
assert.ok(!urls.includes('https://arstechnica.com/old'), 'old item dropped');
assert.ok(urls.includes('https://telex.hu/techtud/2026/12/03/b'), 'Telex tech item kept');
assert.ok(!urls.includes('https://telex.hu/belfold/2026/12/03/a'), 'Telex non-tech section filtered by urlInclude');
assert.ok(urls.includes('https://www.heise.de/news/x'), 'Atom feed parsed');
const hvg = data.items.find((i) => i.url.endsWith('x1'));
assert.ok(hvg.publishedAt, 'hvg "Z" date parsed');
assert.equal(data.items.find((i) => i.url.endsWith('x2')).hidden, true, 'non-tech item hidden');
assert.ok(data.items.every((i) => !('text' in i)), 'outlet text never published');
assert.ok(data.sources.every((s) => !('feed' in s)), 'feed URLs not published');
assert.equal(data.sources.find((s) => s.id === 'ars').health.ok, true);

// Second run keeps analysed items and does not duplicate
execFileSync('node', [join(ROOT, 'scripts/update.mjs')], { env, stdio: 'ignore' });
const data2 = JSON.parse(await readFile(out, 'utf8'));
assert.equal(data2.items.length, data.items.length, 'no duplicates on re-run');

// Normaliser guards bad model output
const n = normalise({ topic: 'nonsense', title: { en: 'X' }, brief: { en: ['a', 'b', 'c', 'd'] }, effects: [{ text: { en: 'e' }, when: 'soon', confidence: 'sure' }] });
assert.equal(n.topic, 'other');
assert.equal(n.brief.en.length, 3);
assert.equal(n.effects[0].when, 'months');
assert.equal(n.effects[0].confidence, 'possible');
assert.throws(() => normalise({}), /title/);
assert.deepEqual(extractJSON('Sure! {"a":1} done'), { a: 1 });

// Update frequency: output carries the schedule; scheduled runs skip until due; manual runs always go
assert.equal(data.schedule.updatesPerDay, 2);
assert.equal(data.schedule.intervalHours, 12);
assert.equal(intervalHours(4), 6);
const t0 = Date.now();
assert.equal(isDue(new Date(t0 - 12 * 36e5).toISOString(), 2, t0), true);
assert.equal(isDue(new Date(t0 - 11 * 36e5).toISOString(), 2, t0), false);
assert.equal(isDue(undefined, 2, t0), true);
const before = await readFile(out, 'utf8');
const sched = execFileSync('node', [join(ROOT, 'scripts/update.mjs')], { env: { ...env, GITHUB_EVENT_NAME: 'schedule' }, encoding: 'utf8' });
assert.match(sched, /Not due yet/);
assert.equal(await readFile(out, 'utf8'), before, 'file untouched when not due');

console.log(`\nAll tests passed. Sample output: ${out}`);
