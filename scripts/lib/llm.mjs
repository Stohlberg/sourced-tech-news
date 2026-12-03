// Free LLM providers (OpenAI-compatible chat APIs), tried in order.
// Groq first, then Google Gemini (free tier), then Mistral (needs a paid plan or credits: its free plan cannot call the API).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class RateLimited extends Error {}

export function providersFromEnv(env = process.env) {
  const list = [];
  if (env.GROQ_API_KEY) {
    list.push({
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: env.GROQ_MODEL || 'openai/gpt-oss-120b',
      extra: { reasoning_effort: 'low' },
    });
    list.push({
      name: 'groq-fallback',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: env.GROQ_API_KEY,
      model: env.GROQ_FALLBACK_MODEL || 'qwen/qwen3.8-27b',
      extra: {},
    });
  }
  if (env.GEMINI_API_KEY) {
    // Model IDs change often: GEMINI_MODEL overrides; the rest are tried in order, a 404 skips to the next.
    const models = env.GEMINI_MODEL
      ? [env.GEMINI_MODEL]
      : ['gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite'];
    for (const model of models) {
      list.push({
        name: 'gemini',
        url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        key: env.GEMINI_API_KEY,
        model,
        extra: {},
      });
    }
  }
  if (env.MISTRAL_API_KEY) {
    list.push({
      name: 'mistral',
      url: 'https://api.mistral.ai/v1/chat/completions',
      key: env.MISTRAL_API_KEY,
      model: env.MISTRAL_MODEL || 'mistral-small-latest',
      extra: {},
    });
  }
  return list;
}

async function callOnce(p, messages, { withExtra }) {
  const body = {
    model: p.model,
    messages,
    temperature: 0.2,
    max_tokens: 2600,
    response_format: { type: 'json_object' },
    ...(withExtra ? p.extra : {}),
  };
  const res = await fetch(p.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 429) throw new RateLimited(`${p.name} rate limited`);
  const txt = await res.text();
  if (!res.ok) {
    const err = new Error(`${p.name} HTTP ${res.status}: ${txt.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const data = JSON.parse(txt);
  const content = data.choices?.[0]?.message?.content || '';
  return { content, usage: data.usage };
}

/** Ask providers in order until one returns parseable JSON. */
export async function completeJSON(providers, messages, log = console.log) {
  let lastErr;
  for (const p of providers) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        let out;
        try {
          out = await callOnce(p, messages, { withExtra: true });
        } catch (e) {
          // Some models reject optional params such as reasoning_effort: retry plainly.
          if (e.status === 400 && Object.keys(p.extra).length) out = await callOnce(p, messages, { withExtra: false });
          else throw e;
        }
        const json = extractJSON(out.content);
        return { json, provider: `${p.name}:${p.model}`, usage: out.usage };
      } catch (e) {
        lastErr = e;
        // Wrong key, no billing, no access or unknown model: retrying will not help.
        if ([401, 402, 403, 404].includes(e.status)) { log(`  ${p.name} ${p.model} unavailable (HTTP ${e.status}), trying next provider`); break; }
        if (e instanceof RateLimited) { log(`  ${e.message}, trying next provider`); break; }
        log(`  ${p.name} attempt ${attempt + 1} failed: ${e.message}`);
        await sleep(3000);
      }
    }
  }
  throw lastErr || new Error('No LLM provider configured');
}

export function extractJSON(s) {
  const t = String(s).trim();
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('Model did not return JSON');
}
