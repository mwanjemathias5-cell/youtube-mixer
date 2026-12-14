const $ = id => document.getElementById(id);
const show = (t, bad) => { $('st').textContent = t; $('st').className = bad ? 'bad' : ''; };
chrome.storage.local.get(['key', 'model', 'spent'], v => {
  $('model').value = v.model || 'claude-opus-5-5';
  if (v.key) { $('key').placeholder = 'Saved: ends …' + v.key.slice(-4); show('Key saved.'); }
  $('sp').textContent = 'AI DJ spend so far on this computer: about $' + (v.spent || 0).toFixed(2);
});
$('save').onclick = () => {
  const k = $('key').value.trim(), o = { model: $('model').value };
  if (k) { if (!/^sk-ant-/.test(k)) return show('That does not look like a Claude API key (it starts with sk-ant-).', true); o.key = k; }
  chrome.storage.local.set(o, () => { $('key').value = ''; if (k) $('key').placeholder = 'Saved: ends …' + k.slice(-4); show('Saved.'); });
};
$('test').onclick = () => { show('Testing…'); chrome.runtime.sendMessage({ type: 'test' }, r => r && !r.error ? show('Working. Model: ' + r.model) : show('Not working: ' + (r && r.error === 'no-key' ? 'no key saved yet' : r && r.error), true)); };
$('del').onclick = () => chrome.storage.local.remove('key', () => { $('key').placeholder = 'sk-ant-…'; show('Key removed from this computer.'); });
