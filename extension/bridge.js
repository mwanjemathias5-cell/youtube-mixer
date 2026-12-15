/* Lets the mixer page ask the Booster for AI DJ tips. The page sends questions; only answers come back, never the key. */
(() => {
  const ok = /^(https:\/\/mwanjemathias5-cell\.github\.io|http:\/\/localhost(:\d+)?|http:\/\/127\.0\.0\.1(:\d+)?)$/;
  if (!ok.test(location.origin)) return;
  const post = m => window.postMessage(Object.assign({ ytmxAI: 'res' }, m), location.origin);
  const status = () => chrome.runtime.sendMessage({ type: 'status' }, s => post(Object.assign({ kind: 'status' }, s || {})));
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.ytmxAI !== 'req') return;
    const d = e.data;
    if (d.kind === 'status') return status();
    if (d.kind === 'search') return chrome.runtime.sendMessage({ type: 'yt-search', q: d.q }, r => post(Object.assign({ kind: 'search', id: d.id }, r || { error: 'no-answer' })));
    if (d.kind === 'check') return chrome.runtime.sendMessage({ type: 'yt-check', ids: Array.isArray(d.ids) ? d.ids.slice(0, 40) : [] }, r => post(Object.assign({ kind: 'check', id: d.id }, r || { error: 'no-answer' })));
    if (d.kind === 'ask') chrome.runtime.sendMessage({ type: 'ai', system: String(d.system || '').slice(0, 20000), user: String(d.user || '').slice(0, 60000), max_tokens: d.max_tokens }, r => post(Object.assign({ kind: 'answer', id: d.id }, r || { error: 'no-answer' })));
  });
  chrome.storage.onChanged.addListener(status);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', status); else status();
})();
