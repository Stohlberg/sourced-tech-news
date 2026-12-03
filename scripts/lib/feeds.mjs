// Fetch and parse RSS 2.0, RSS 1.0 (RDF) and Atom feeds into one simple item shape.
import { XMLParser } from 'fast-xml-parser';
import { createHash } from 'node:crypto';

const UA = 'SourcedNewsBot/1.0 (personal tech news reader; RSS only)';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  cdataPropName: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
});

const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

function text(v) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return text(v['#text'] ?? '');
  return '';
}

export function stripHtml(html) {
  return String(html || '')
    .replace(/<(script|style|figure|figcaption)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function atomLink(links) {
  const list = arr(links);
  const alt = list.find((l) => typeof l === 'object' && (!l['@rel'] || l['@rel'] === 'alternate'));
  const any = alt || list[0];
  return typeof any === 'string' ? any : any?.['@href'] || '';
}

function parseDate(s) {
  if (!s) return null;
  let str = String(s).trim();
  // hvg.hu uses "Wed, 02 Dec 2026 19:03:00 Z"
  str = str.replace(/ Z$/, ' GMT');
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function idFor(url) {
  return createHash('sha1').update(url).digest('hex').slice(0, 16);
}

export function parseFeed(xml, source) {
  const doc = parser.parse(xml);
  let raw = [];
  if (doc.rss?.channel) {
    raw = arr(doc.rss.channel.item).map((it) => ({
      title: text(it.title),
      url: text(it.link) || text(it.guid),
      date: parseDate(text(it.pubDate) || text(it['dc:date'])),
      body: text(it['content:encoded']) || text(it.description),
    }));
  } else if (doc.feed) {
    raw = arr(doc.feed.entry).map((it) => ({
      title: text(it.title),
      url: atomLink(it.link),
      date: parseDate(text(it.published) || text(it.updated)),
      body: text(it.content) || text(it.summary),
    }));
  } else if (doc['rdf:RDF']) {
    raw = arr(doc['rdf:RDF'].item).map((it) => ({
      title: text(it.title),
      url: text(it.link),
      date: parseDate(text(it['dc:date'])),
      body: text(it.description),
    }));
  }
  return raw
    .filter((it) => it.title && /^https?:\/\//.test(it.url))
    .filter((it) => !source.urlInclude || it.url.includes(source.urlInclude))
    .map((it) => ({
      id: idFor(it.url),
      sourceId: source.id,
      url: it.url,
      publishedAt: it.date,
      originalTitle: stripHtml(it.title),
      text: stripHtml(it.body).slice(0, 5000),
    }));
}

export async function fetchFeed(source, { timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(source.feed, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseFeed(await res.text(), source);
  } finally {
    clearTimeout(t);
  }
}
