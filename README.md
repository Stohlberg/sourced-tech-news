# Sourced: trusted tech news

Tech news from reliable outlets only. Each story gets **key facts**, a **30-second brief** and a
**"How this affects the world"** reasoning section, in **English and Hungarian**. Read the
whole world's tech news, or filter by country (US, UK, Germany, Hungary, India).

It costs nothing to run: GitHub Actions + GitHub Pages + a free AI key.

## How it works

```
every hour (GitHub Actions)
  sources.json ──► read each outlet's RSS feed ──► pick 2 new stories
              ──► free AI (Groq, fallback Mistral) writes facts, brief, reasoning (EN + HU)
              ──► docs/data/news.json  (committed)
GitHub Pages serves docs/ ──► the app reads news.json
```

- Only the outlets in `sources.json` are used. Ratings for each are in that file
  (Media Bias/Fact Check, Ad Fontes Media, Reuters Institute Digital News Report 2026).
- The outlet's own text is **never republished**: only our short analysis and a link to the original.
- The AI key lives in GitHub Secrets, never in the app or on your phone.

## Setup (10 minutes)

1. **Free AI key**: sign up at [console.groq.com](https://console.groq.com) → API Keys → Create.
   Optional backup: [Mistral](https://console.mistral.ai) (free Experiment plan).
2. In this repo on GitHub: **Settings → Secrets and variables → Actions → New repository secret**
   - `GROQ_API_KEY` = your Groq key
   - `GEMINI_API_KEY` = a free Google AI Studio key (aistudio.google.com/apikey)
   - `MISTRAL_API_KEY` = optional; Mistral's free plan cannot call the API (error 402), it needs a paid plan or credits
3. **Settings → Pages**: Source = *Deploy from a branch*, Branch = `main`, folder = `/docs`. Save.
4. **Actions → Update news → Run workflow** to fill the feed right away. After that it runs every hour.
5. Open `https://<your-username>.github.io/<repo-name>/` on your phone, then *Add to Home screen*.

## Free-tier budget

Groq's free plan allows about 200K tokens/day on `openai/gpt-oss-120b`. One story costs about
3K tokens, so the default of **2 stories per hourly run (≈48/day)** stays well inside it.
Change it with the repository variable `MAX_ANALYZE`. Stories waiting for analysis still show in
the feed with a link to the original.

## Editing sources

Edit `sources.json` on GitHub. Each source needs `id`, `name`, `country` (2-letter code), `lang`,
`feed` (RSS/Atom URL) and `rating` (why it is trusted). `urlInclude` keeps only links containing that
text (used for Telex, whose feed mixes all sections). Set `"enabled": false` to stop a source.
In the app, Settings also lets each reader hide sources on their own device.

## Local development

```bash
npm install
npm test                       # offline test with fake feeds and a mock AI
GROQ_API_KEY=... npm run update  # real run: fetch feeds, analyse 2 stories
npm run serve                  # open http://localhost:4173
```

## Files

| Path | What it is |
|---|---|
| `sources.json` | The trusted source list |
| `scripts/update.mjs` | Hourly job: feeds → AI → `docs/data/news.json` |
| `scripts/lib/` | Feed parser, AI providers, prompt and output checks |
| `.github/workflows/update-news.yml` | The hourly schedule |
| `docs/` | The app (plain HTML/CSS/JS, no build step) |


## Update frequency

Edit `config.json`: `updatesPerDay` (default 2) and `storiesPerRun` (default 12). The workflow wakes every hour and only does real work when an update is due, so no cron editing is needed. A manual "Run workflow" always runs. Keep updatesPerDay x storiesPerRun under about 40 on Groq's free tier.
