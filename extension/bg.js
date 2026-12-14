/* DJ Desh Booster background: the only place the Claude API key is used. The mixer page never sees it. */
const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };
const get = k => new Promise(r => chrome.storage.local.get(k, v => r(v)));
const set = o => new Promise(r => chrome.storage.local.set(o, r));

async function ask({ system, user, max_tokens }) {
  const { key, model = 'claude-opus-5-5', spent = 0 } = await get(['key', 'model', 'spent']);
  if (!key) return { error: 'no-key' };
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: Math.min(max_tokens || 600, 1200), system, messages: [{ role: 'user', content: user }] })
    });
  } catch (e) { return { error: 'network: ' + (e && e.message || e) }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: (j.error && j.error.message) || ('HTTP ' + r.status), status: r.status };
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  const u = j.usage || {}, p = PRICE[model] || PRICE['claude-opus-5-5'];
  const cost = ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1]) / 1e6;
  await set({ spent: spent + cost });
  return { text, model, cost, spent: spent + cost };
}

/* YouTube search without any key: read YouTube's own results page. */
async function ytSearch(q) {
  let h;
  try { h = await (await fetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=EgIQAQ%253D%253D&hl=en&gl=UG', { credentials: 'omit' })).text(); }
  catch (e) { return { error: 'network' }; }
  const m = h.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
  if (!m) return { error: 'no-results-page' };
  let d; try { d = JSON.parse(m[1]); } catch (e) { return { error: 'parse' }; }
  const out = [];
  (function walk(o) {
    if (!o || typeof o !== 'object' || out.length >= 20) return;
    if (o.videoRenderer) { const v = o.videoRenderer; if (v.videoId) out.push({ id: v.videoId, title: (v.title && v.title.runs || []).map(r => r.text).join(''), channel: v.ownerText && v.ownerText.runs && v.ownerText.runs[0].text || '', len: v.lengthText && v.lengthText.simpleText || '', views: v.viewCountText && v.viewCountText.simpleText || '' }); return; }
    for (const k in o) walk(o[k]);
  })(d);
  return { results: out };
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  (async () => {
    if (m.type === 'yt-search') return reply(await ytSearch(String(m.q || '').slice(0, 200)));
    if (m.type === 'ai') return reply(await ask(m));
    if (m.type === 'status') { const { key, model = 'claude-opus-5-5', spent = 0 } = await get(['key', 'model', 'spent']); return reply({ hasKey: !!key, model, spent }); }
    if (m.type === 'test') return reply(await ask({ system: 'Reply with the single word OK.', user: 'Test', max_tokens: 5 }));
    reply({ error: 'unknown' });
  })();
  return true;
});
