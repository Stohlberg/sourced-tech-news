/* Sourced app: reads data/news.json (written by the scheduled GitHub Action) and renders it. No build step. */
(() => {
  'use strict';

  // Link for "Add a source": the sources.json file in your GitHub repo. Set by the repo owner.
  const REPO_CONFIG_URL = 'https://github.com/Stohlberg/sourced-tech-news/edit/main/config.json';
  const REPO_SOURCES_URL = 'https://github.com/Stohlberg/sourced-tech-news/edit/main/sources.json';
  const DATA_URL = 'data/news.json';
  const COUNTRY_COLORS = ['#e6261f', '#0a5cff', '#ffb400', '#00a05a', '#7a8391'];

  const app = document.getElementById('app');
  const sheetRoot = document.getElementById('sheet-root');

  // ---------- Preferences (kept in this browser only) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sourced.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('sourced.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const navLang = (navigator.language || 'en').toLowerCase().startsWith('hu') ? 'hu' : 'en';
  const state = {
    data: null,
    error: null,
    lang: store.get('lang', navLang),
    region: store.get('region', 'all'),
    topic: 'all',
    off: new Set(store.get('off', [])),
    waiting: store.get('waiting', false), // also list stories that have no analysis yet
    mode: 'facts',
    sheet: false,
    query: '',
  };

  // ---------- Helpers ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = () => window.I18N[state.lang];
  const t = (key, vars = {}) => String(key.split('.').reduce((o, k) => (o ? o[k] : undefined), T()) ?? key)
    .replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  const pick = (pair) => (pair ? pair[state.lang] || pair.en || pair.hu || '' : '');
  const pickList = (pair) => (pair ? (pair[state.lang]?.length ? pair[state.lang] : pair.en || pair.hu || []) : []);
  const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : '#');
  const topicColor = (topic) => `var(--c-${topic || 'other'}, var(--c-other))`;

  function ago(iso) {
    if (!iso) return '';
    const diff = (Date.parse(iso) - Date.now()) / 1000;
    const rtf = new Intl.RelativeTimeFormat(state.lang, { numeric: 'auto', style: 'short' });
    const abs = Math.abs(diff);
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  }
  const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString(state.lang === 'hu' ? 'hu-HU' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

  const icon = {
    gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    globe: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    back: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    shield: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M12 2l7 3v6c0 5-3.5 9-7 11-3.5-2-7-6-7-11V5z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
    out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>',
    search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    logo: '<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path d="M4 22 L12 14 L18 14 L26 6" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="14" r="4" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/><circle cx="26" cy="6" r="3.5" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/></svg>',
  };

  // ---------- Data ----------
  const sourceById = (id) => state.data?.sources.find((s) => s.id === id) || { name: id, country: '' };

  function visibleItems() {
    if (!state.data) return [];
    return state.data.items.filter((it) => !it.hidden
      && (state.waiting || it.analysis)
      && !state.off.has(it.sourceId)
      && (state.region === 'all' || it.country === state.region));
  }

  function countries() {
    const map = new Map();
    for (const s of state.data?.sources || []) {
      if (s.enabled === false) continue;
      map.set(s.country, (map.get(s.country) || 0) + 1);
    }
    return [...map.entries()].map(([code, count], i) => ({ code, count, name: t('country.' + code), color: COUNTRY_COLORS[i % COUNTRY_COLORS.length] }))
      .sort((a, b) => a.name.localeCompare(b.name, state.lang));
  }

  async function load() {
    try {
      const res = await fetch(DATA_URL + '?t=' + Math.floor(Date.now() / 300000), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      state.error = null;
    } catch (e) {
      state.error = e;
    }
    render();
  }

  // ---------- Views ----------
  function header() {
    return `<header class="top">
      <a class="brand" href="#/">${icon.logo}<span><b>Sourced</b><small>${esc(t('tagline'))}</small></span></a>
      <div class="top-actions">
        <div class="seg" role="group" aria-label="${esc(t('language'))}">
          <button type="button" data-lang="en" aria-pressed="${state.lang === 'en'}">EN</button>
          <button type="button" data-lang="hu" aria-pressed="${state.lang === 'hu'}">HU</button>
        </div>
        <a class="icon-btn" href="#/settings" aria-label="${esc(t('settings'))}">${icon.gear}</a>
      </div>
    </header>`;
  }

  function regionLabel() {
    return state.region === 'all' ? t('global') : t('country.' + state.region);
  }

  function feedView() {
    if (state.error) return header() + `<div class="state"><h2>${esc(t('loadError'))}</h2><button class="btn btn-ghost" data-act="retry">${esc(t('retry'))}</button></div>`;
    if (!state.data) return header() + `<p class="sr">${esc(t('loading'))}</p><div class="skeleton"></div>`;

    const all = visibleItems();
    const topicsPresent = [...new Set(all.map((i) => i.analysis?.topic).filter(Boolean))];
    if (state.topic !== 'all' && !topicsPresent.includes(state.topic)) state.topic = 'all';
    const items = state.topic === 'all' ? all : all.filter((i) => i.analysis?.topic === state.topic);
    const activeSources = state.data.sources.filter((s) => s.enabled !== false && !state.off.has(s.id)).length;

    const chips = ['all', ...topicsPresent].map((k) => `<button type="button" class="chip" data-topic="${esc(k)}" aria-pressed="${state.topic === k}">
      ${k === 'all' ? '' : `<span class="dot" style="--dot:${topicColor(k)}"></span>`}${esc(k === 'all' ? t('all') : t('topic.' + k))}</button>`).join('');

    let body;
    if (!state.data.items.length) body = `<div class="state"><h2>${esc(t('noData'))}</h2><p>${esc(t('noDataLong'))}</p></div>`;
    else if (!items.length) body = `<div class="state"><h2>${esc(t('noneHere'))}</h2><p>${esc(t('noneHereLong'))}</p></div>`;
    else {
      const leadIdx = items.findIndex((i) => i.analysis);
      const lead = leadIdx >= 0 ? items[leadIdx] : null;
      const rest = items.filter((_, i) => i !== leadIdx);
      body = `<div class="feed">${lead ? leadCard(lead) : ''}<div class="list">${rest.map(rowCard).join('')}</div></div>`;
    }

    return header() + `
      <div class="bar">
        <button type="button" class="region-btn" data-act="sheet" aria-haspopup="dialog">${icon.globe}${esc(regionLabel())}${icon.down}</button>
        <span class="meta">${esc(t('updated', { time: clock(state.data.generatedAt) }))} · ${esc(t('sourcesN', { n: activeSources }))}</span>
      </div>
      <nav class="chips" aria-label="Topics">${chips}</nav>
      ${body}`;
  }

  function leadCard(it) {
    const a = it.analysis;
    const s = sourceById(it.sourceId);
    return `<article class="lead">
      <div class="src"><span class="tag-src">${esc(s.name)}</span>${icon.shield}<span>${esc(t('trusted'))}</span><span style="opacity:.85">· ${esc(ago(it.publishedAt))} · ${esc(it.country)}</span></div>
      <h2><a href="#/a/${esc(it.id)}">${esc(pick(a.title))}</a></h2>
      <p>${esc(pick(a.lede))}</p>
      <div class="actions">
        <a class="btn btn-light" href="#/a/${esc(it.id)}/brief">${esc(t('briefSummary'))}</a>
        <a class="btn btn-dark" href="#/a/${esc(it.id)}/why"><span class="dot" style="--dot:var(--amber)"></span>${esc(t('whyMatters'))}</a>
      </div>
    </article>`;
  }

  function rowCard(it) {
    const a = it.analysis;
    const s = sourceById(it.sourceId);
    const color = topicColor(a?.topic);
    return `<a class="row" href="#/a/${esc(it.id)}" style="--dot:${color}">
      <span class="rail" aria-hidden="true"><i></i><u></u></span>
      <span class="row-body">
        <span class="row-meta"><b>${esc(s.name)}</b><span>· ${esc(ago(it.publishedAt))}</span><span class="cc">${esc(it.country)}</span></span>
        <h3>${esc(a ? pick(a.title) : it.originalTitle)}</h3>
        ${a ? `<span class="row-topic"><span class="dot"></span>${esc(t('topic.' + a.topic))}</span>` : `<span class="pending">${esc(t('pending'))}</span>`}
      </span>
    </a>`;
  }

  function articleView(id, focus) {
    if (!state.data) return feedView();
    const it = state.data.items.find((i) => i.id === id);
    if (!it) { location.hash = '#/'; return ''; }
    const s = sourceById(it.sourceId);
    const a = it.analysis;
    const top = `<div class="article-top"><a class="icon-btn" href="#/" aria-label="${esc(t('back'))}">${icon.back}</a></div>`;
    const srcRow = `<div class="src-row"><span class="tag-src dark">${esc(s.name)}</span>
      <span class="trusted">${icon.shield}${esc(t('trusted'))}</span>
      <span>· ${esc(ago(it.publishedAt))} · ${esc(it.country)}${a ? ' · ' + esc(t('topic.' + a.topic)) : ''}</span></div>`;
    const readLink = `<a class="btn btn-ghost" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener">${esc(t('readFull', { source: s.name }))}${icon.out}</a>`;

    if (!a) {
      return top + `<div class="article">${srcRow}<h1>${esc(it.originalTitle)}</h1><p class="notice">${esc(t('pendingLong'))}</p>${readLink}</div>`;
    }

    const showOrig = pick(a.title) !== it.originalTitle && it.lang !== state.lang;
    const tabs = `<div class="tabs" role="tablist" aria-label="${esc(t('readingMode'))}">
      <button role="tab" type="button" data-mode="facts" aria-selected="${state.mode === 'facts'}">${esc(t('keyFacts'))}</button>
      <button role="tab" type="button" data-mode="brief" aria-selected="${state.mode === 'brief'}">${esc(t('briefSummary'))}</button>
    </div>`;
    const facts = `<p class="lede">${esc(pick(a.lede))}</p>
      <ul class="facts">${pickList(a.facts).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
    const brief = `<div class="brief"><div class="brief-head">${esc(t('inSeconds'))}<span>${esc(t('points', { n: pickList(a.brief).length }))}</span></div>
      <ol>${pickList(a.brief).map((p) => `<li>${esc(p)}</li>`).join('')}</ol></div>`;

    const stops = [{ title: t('startFacts'), text: pick(a.lede), color: 'var(--amber)' },
      ...a.effects.map((e, i) => ({ title: pick(e.area), text: pick(e.text), when: e.when, conf: e.confidence, color: ['var(--c-ai)', 'var(--c-policy)', 'var(--c-security)', '#ffffff'][i % 4] }))];
    const why = `<section class="why" id="why" aria-labelledby="why-h">
      <div class="why-kicker"><i></i>${esc(t('reasoning'))}</div>
      <h2 id="why-h">${esc(t('howAffects'))}</h2>
      <p class="why-sub">${esc(t('howAffectsSub'))}</p>
      <ol class="stops">${stops.map((st, i) => `<li class="stop" style="--stop:${st.color};--next:${stops[i + 1]?.color || 'transparent'}">
        <span class="stop-rail" aria-hidden="true"><i></i><u></u></span>
        <div class="stop-body"><b>${esc(st.title)}</b><p>${esc(st.text)}</p>
          ${st.when ? `<div class="pills"><span class="pill">${esc(t('when.' + st.when))}</span><span class="pill out">${esc(t('confidence.' + st.conf))}</span></div>` : ''}
        </div></li>`).join('')}</ol>
      <div class="basis"><b>${esc(t('basedOn'))}</b> ${esc(pick(a.basis) || s.name)}. ${esc(t('aiNote'))}</div>
    </section>`;

    if (focus === 'why') requestAnimationFrame(() => document.getElementById('why')?.scrollIntoView({ block: 'start' }));
    return top + `<div class="article">${srcRow}<h1>${esc(pick(a.title))}</h1>
      ${showOrig ? `<p class="orig">${esc(it.originalTitle)}</p>` : ''}
      ${tabs}${state.mode === 'brief' ? brief : facts}${readLink}</div>${why}`;
  }

  function settingsView() {
    const srcs = state.data?.sources || [];
    const groups = new Map();
    for (const s of srcs.filter((x) => x.enabled !== false)) {
      if (!groups.has(s.country)) groups.set(s.country, []);
      groups.get(s.country).push(s);
    }
    const regionOpts = [['all', t('global')], ...countries().map((c) => [c.code, c.name])]
      .map(([v, l]) => `<option value="${esc(v)}"${state.region === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const sourceRows = [...groups.entries()].map(([cc, list]) => `<span class="group-label">${esc(t('country.' + cc))}</span>
      ${list.map((s) => `<div class="source">
        <div class="source-info"><b>${esc(s.name)}</b>
          <small>${s.health ? `<span class="health${s.health.ok ? '' : ' bad'}" title="${esc(s.health.ok ? t('feedOk') : t('feedErr'))}"></span>` : ''}${esc(s.kind || '')}</small>
          <small>${esc(s.rating || '')}</small></div>
        <button type="button" class="switch" role="switch" data-src="${esc(s.id)}" aria-checked="${!state.off.has(s.id)}" aria-label="${esc(s.name)}"></button>
      </div>`).join('')}`).join('');

    const sch = state.data?.schedule;
    const nextAt = sch && state.data.generatedAt ? new Date(Date.parse(state.data.generatedAt) + sch.intervalHours * 36e5).toISOString() : '';
    const freq = sch ? `<section class="card"><h2>${esc(t('updateFreq'))}</h2>
          <p>${esc(t('updateFreqNow', { n: sch.updatesPerDay, h: Math.round(sch.intervalHours * 10) / 10, s: sch.storiesPerRun }))} ${nextAt ? esc(t('updateFreqNext', { time: clock(nextAt) })) : ''}</p>
          <p>${esc(t('updateFreqHelp'))}</p>
          <a class="add-link" href="${esc(REPO_CONFIG_URL)}" target="_blank" rel="noopener">${esc(t('updateFreqEdit'))}</a>
        </section>` : '';

    return `<div class="settings"><header class="top" style="justify-content:flex-start">
        <a class="icon-btn" href="#/" aria-label="${esc(t('back'))}">${icon.back}</a><h1>${esc(t('settings'))}</h1></header>
      <div class="cards">
        <section class="card"><h2>${esc(t('reading'))}</h2>
          <div class="line"><span>${esc(t('language'))}</span>
            <div class="seg" role="group" aria-label="${esc(t('language'))}">
              <button type="button" data-lang="en" aria-pressed="${state.lang === 'en'}">English</button>
              <button type="button" data-lang="hu" aria-pressed="${state.lang === 'hu'}">Magyar</button></div></div>
          <div class="line"><label for="region-sel">${esc(t('defaultRegion'))}</label><select id="region-sel">${regionOpts}</select></div>
        </section>
        ${freq}
        <section class="card"><h2>${esc(t('showWaiting'))}</h2><p>${esc(t('showWaitingHelp'))}</p>
          <div class="line"><span>${esc(t('showWaiting'))}</span>
            <button type="button" class="switch" role="switch" data-act="waiting" aria-checked="${state.waiting}" aria-label="${esc(t('showWaiting'))}"></button></div>
        </section>
        <section class="card"><h2>${esc(t('trustedSources'))}</h2><p>${esc(t('trustedSourcesSub'))}</p>
          ${sourceRows}
          <p style="margin-top:6px">${esc(t('addSourceHelp'))}</p>
          <a class="add-link" href="${esc(REPO_SOURCES_URL)}" target="_blank" rel="noopener">+ ${esc(t('addSource'))}</a>
        </section>
        <section class="card"><h2>${esc(t('about'))}</h2><p>${esc(t('aboutText'))}</p></section>
      </div></div>`;
  }

  function sheetView() {
    const q = state.query.trim().toLowerCase();
    const list = countries().filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
    return `<div class="scrim" data-act="close-sheet">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
        <span class="grab" aria-hidden="true"></span>
        <div class="sheet-head"><h2 id="sheet-h">${esc(t('newsFrom'))}</h2>
          <button type="button" class="icon-btn" data-act="close-sheet" aria-label="${esc(t('close'))}">${icon.close}</button></div>
        <label class="search">${icon.search}<span class="sr">${esc(t('searchCountries'))}</span>
          <input id="country-q" type="search" placeholder="${esc(t('searchCountries'))}" value="${esc(state.query)}" autocomplete="off"></label>
        <button type="button" class="opt global" data-region="all" aria-pressed="${state.region === 'all'}">
          <span class="code" style="--dot:currentColor">${icon.globe}</span>
          <span class="name">${esc(t('global'))}<small>${esc(t('allTrusted'))}</small></span></button>
        <span class="label-sm">${esc(t('pickCountry'))}</span>
        <div>${list.map((c) => `<button type="button" class="opt" data-region="${esc(c.code)}" aria-pressed="${state.region === c.code}">
          <span class="code" style="--dot:${c.color}">${esc(c.code)}</span><span class="name">${esc(c.name)}</span>
          <span class="count">${esc(c.count === 1 ? t('nSource1') : t('nSources', { n: c.count }))}</span></button>`).join('')}</div>
      </div></div>`;
  }

  // ---------- Render + routing ----------
  function route() {
    const parts = (location.hash || '#/').slice(2).split('/');
    return { view: parts[0] || 'feed', id: parts[1], focus: parts[2] };
  }

  let lastRoute = '';
  function render() {
    document.documentElement.lang = state.lang;
    const r = route();
    const key = location.hash;
    if (r.view === 'a') {
      if (key !== lastRoute) state.mode = r.focus === 'brief' ? 'brief' : 'facts';
      app.innerHTML = articleView(r.id, key !== lastRoute ? r.focus : null);
    } else if (r.view === 'settings') app.innerHTML = settingsView();
    else app.innerHTML = feedView();
    if (key !== lastRoute) window.scrollTo(0, 0);
    lastRoute = key;
    renderSheet();
  }

  function renderSheet() {
    sheetRoot.innerHTML = state.sheet ? sheetView() : '';
    document.body.style.overflow = state.sheet ? 'hidden' : '';
  }

  function setLang(l) { state.lang = l; store.set('lang', l); render(); }

  // ---------- Events ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-lang],[data-topic],[data-mode],[data-act],[data-region],[data-src]');
    if (!el) return;
    if (el.dataset.lang) return setLang(el.dataset.lang);
    if (el.dataset.topic) { state.topic = el.dataset.topic; return render(); }
    if (el.dataset.mode) { state.mode = el.dataset.mode; return render(); }
    if (el.dataset.region) {
      state.region = el.dataset.region; store.set('region', state.region);
      state.sheet = false; state.query = ''; return render();
    }
    if (el.dataset.src) {
      const id = el.dataset.src;
      if (state.off.has(id)) state.off.delete(id); else state.off.add(id);
      store.set('off', [...state.off]);
      el.setAttribute('aria-checked', String(!state.off.has(id)));
      return;
    }
    const act = el.dataset.act;
    if (act === 'waiting') {
      state.waiting = !state.waiting; store.set('waiting', state.waiting);
      el.setAttribute('aria-checked', String(state.waiting));
      return;
    }
    if (act === 'retry') { state.error = null; render(); load(); }
    if (act === 'sheet') { state.sheet = true; renderSheet(); setTimeout(() => document.getElementById('country-q')?.focus(), 50); }
    if (act === 'close-sheet' && (e.target === el || el.tagName === 'BUTTON')) { state.sheet = false; state.query = ''; renderSheet(); }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'country-q') {
      state.query = e.target.value;
      const pos = e.target.selectionStart;
      renderSheet();
      const input = document.getElementById('country-q');
      input.focus(); input.setSelectionRange(pos, pos);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'region-sel') { state.region = e.target.value; store.set('region', state.region); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.sheet) { state.sheet = false; renderSheet(); }
  });
  window.addEventListener('hashchange', render);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.data && Date.now() - Date.parse(state.data.generatedAt) > 3600e3) load(); });

  render();
  load();
})();
