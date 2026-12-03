# Sourced: notes for Claude Code

Owner: Norbert (Budapest). Wants short, to-the-point answers. App UI is bilingual EN/HU.

## What this is
A tech news web app. Data pipeline in `scripts/` (Node 20+, one dependency: fast-xml-parser)
runs hourly in GitHub Actions and writes `docs/data/news.json`. The app in `docs/` is plain
HTML/CSS/JS with no build step, served by GitHub Pages from `/docs`.

## Next task: redesign with the Hallmark plugin
The owner wants a redesign using the **Hallmark** plugin. Scope:
- Restyle `docs/styles.css` and, where needed, the markup in `docs/app.js` view functions
  (`header`, `feedView`, `leadCard`, `rowCard`, `articleView`, `settingsView`, `sheetView`).
- Keep every feature and state: language toggle EN/HU, Global/country sheet with search, topic
  chips, lead story, list rows, pending-analysis rows, article with Key facts / Brief summary tabs,
  the "How this affects the world" reasoning section (stops with when + confidence tags),
  settings (language, default region, per-source switches with ratings and feed health, add-source link),
  empty, loading and error states, dark mode.
- Keep the data contract (`docs/data/news.json`, shape below) and the `esc()` escaping of all data.
- Keep accessibility: 44px tap targets, real buttons/links, visible focus, 4.5:1 contrast.
- Test with `scripts/test/` fixtures (`npm test`) and sample data; never commit sample data
  into `docs/data/news.json`.

Current look ("transit map"): Figtree, white ground, blue #0a5cff lead card, topic colours as
line colours, reasoning drawn as a route of stops on a dark band. Tokens are at the top of `styles.css`.

## Data contract (docs/data/news.json)
```
{ generatedAt, schedule: { updatesPerDay, storiesPerRun, intervalHours },
  sources: [{ id, name, country, lang, homepage, kind, rating, enabled, health: {ok, items, new} | null }],
  items: [{ id, sourceId, url, publishedAt, originalTitle, country, lang, fetchedAt, hidden?,
            analysis?: { topic, title:{en,hu}, lede:{en,hu}, facts:{en:[],hu:[]}, brief:{en:[3],hu:[3]},
                         effects:[{ area:{en,hu}, text:{en,hu}, when: short|months|long,
                                    confidence: very_likely|likely|possible }],
                         basis:{en,hu}, provider, at } }] }
```
Items without `analysis` are new and waiting; show them with the original title and a link.

## Update frequency
`config.json` (`updatesPerDay` 1-24, `storiesPerRun` 1-25) sets the rhythm. The workflow wakes hourly; `scripts/lib/schedule.mjs` skips scheduled runs that are not due. Manual runs always go. Settings shows the schedule and links to the file (a static page cannot change GitHub cron). Budget: updatesPerDay x storiesPerRun should stay under ~40 on Groq free.

## Rules
- Never publish the outlets' article text (the pipeline strips `text` before writing).
- AI keys only in GitHub Secrets (`GROQ_API_KEY`, `MISTRAL_API_KEY`).
- Groq free tier: ~8K tokens/min, ~200K/day on openai/gpt-oss-120b. Keep `MAX_ANALYZE` small.
- Sources must have a documented reliability basis in `sources.json` → `rating`.
