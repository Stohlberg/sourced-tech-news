// Builds the prompt for one article and normalises the model's answer.

export const TOPICS = ['ai', 'chips', 'security', 'policy', 'space', 'devices', 'software', 'business', 'science', 'energy', 'other'];
const WHEN = ['short', 'months', 'long'];
const SURE = ['very_likely', 'likely', 'possible'];

const SYSTEM = `You are the analysis desk of a careful tech news app. You read ONE news item (title + text from the outlet's RSS feed) and return JSON only.

Rules:
- Use ONLY facts stated in the given text. Never add numbers, names, dates or claims that are not in it. If the text is thin, say less.
- "facts" are neutral statements of what happened. "effects" are your reasoned implications: they must follow logically from the facts, and their confidence must be honest.
- Write natural English for "en" fields and natural, fluent Hungarian (not word-for-word translation) for "hu" fields.
- Keep it short and plain. No hype, no opinions about who is right.
- isTech is false if the item is not about technology, science, engineering, the tech industry or tech policy (e.g. pure politics, sport, diet tips).

Return exactly this JSON shape:
{
  "isTech": true,
  "topic": one of ${JSON.stringify(TOPICS)},
  "title": {"en": "clear headline, max 14 words", "hu": "..."},
  "lede": {"en": "one sentence: what happened", "hu": "..."},
  "facts": {"en": ["2-4 short fact bullets"], "hu": ["..."]},
  "brief": {"en": ["exactly 3 points, max 22 words each, together a 30-second summary"], "hu": ["..."]},
  "effects": [
    {"area": {"en": "e.g. Tech industry / Users / Economy & markets / Global rules / Security / Environment", "hu": "..."},
     "text": {"en": "1-2 sentences on how the facts affect this area and why", "hu": "..."},
     "when": one of ${JSON.stringify(WHEN)},
     "confidence": one of ${JSON.stringify(SURE)}}
  ],
  "basis": {"en": "one line: what the analysis is based on", "hu": "..."}
}
Give 3 or 4 effects, ordered from most direct to most indirect.`;

export function buildMessages(item, source) {
  const user = `Outlet: ${source.name} (${source.country}, language: ${source.lang})
Published: ${item.publishedAt || 'unknown'}
URL: ${item.url}
Title: ${item.originalTitle}
Text:
${item.text || '(no text in feed, use the title only and keep the analysis minimal)'}`;
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ];
}

const s = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pair = (o, max) => ({ en: s(o?.en, max), hu: s(o?.hu, max) });
const list = (o, n, max) => ({
  en: (Array.isArray(o?.en) ? o.en : []).map((x) => s(x, max)).filter(Boolean).slice(0, n),
  hu: (Array.isArray(o?.hu) ? o.hu : []).map((x) => s(x, max)).filter(Boolean).slice(0, n),
});

/** Validate and clean the model output so the app never receives unexpected shapes. */
export function normalise(json) {
  const out = {
    isTech: json?.isTech !== false,
    topic: TOPICS.includes(json?.topic) ? json.topic : 'other',
    title: pair(json?.title, 160),
    lede: pair(json?.lede, 300),
    facts: list(json?.facts, 4, 260),
    brief: list(json?.brief, 3, 220),
    effects: (Array.isArray(json?.effects) ? json.effects : []).slice(0, 4).map((e) => ({
      area: pair(e?.area, 40),
      text: pair(e?.text, 420),
      when: WHEN.includes(e?.when) ? e.when : 'months',
      confidence: SURE.includes(e?.confidence) ? e.confidence : 'possible',
    })).filter((e) => e.text.en || e.text.hu),
    basis: pair(json?.basis, 200),
  };
  if (!out.title.en && !out.title.hu) throw new Error('Analysis missing title');
  if (out.brief.en.length + out.brief.hu.length === 0) throw new Error('Analysis missing brief');
  return out;
}
