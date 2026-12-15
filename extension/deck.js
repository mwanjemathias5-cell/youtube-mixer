/* YouTube Mixer Booster: runs inside each YouTube player on the mixer page only.
   It takes the video's sound into Web Audio so the mixer can send it to headphones,
   shape it with bass/mid/treble, and measure its BPM. */
(() => {
  const ALLOWED = /^(https:\/\/mwanjemathias5-cell\.github\.io|http:\/\/localhost(:\d+)?|http:\/\/127\.0\.0\.1(:\d+)?)$/;
  const top = (location.ancestorOrigins && location.ancestorOrigins[0]) || '';
  if (!ALLOWED.test(top) || window.top === window) return;

  const send = m => { try { parent.postMessage(Object.assign({ ytmx: true }, m), top); } catch (e) {} };
  let ctx = null, video = null, src = null, lo, mi, hi, hp, vol, an, esend, dly, fbk, wet, manualVol = false, sinkLabel = '', eq = { low: 0, mid: 0, high: 0 };

  const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);

  async function ensure() {
    const v = document.querySelector('video');
    if (!v) return 'no-video';
    if (src && video === v) {
      if (ctx.state !== 'running') await withTimeout(ctx.resume(), 400);
      return ctx.state === 'running' ? null : 'blocked';
    }
    if (src && video !== v) return 'replaced';
    ctx = ctx || new AudioContext({ latencyHint: 'playback' });
    await withTimeout(ctx.resume(), 400);
    // Only take over the sound once audio is allowed to run, so the deck never goes silent.
    if (ctx.state !== 'running') return 'blocked';
    video = v;
    src = ctx.createMediaElementSource(v);
    lo = ctx.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 200;
    mi = ctx.createBiquadFilter(); mi.type = 'peaking'; mi.frequency.value = 1000; mi.Q.value = 0.8;
    hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 4000;
    hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 10; hp.Q.value = 0.9;
    vol = ctx.createGain();
    an = ctx.createAnalyser(); an.fftSize = 2048;
    src.connect(lo); lo.connect(mi); mi.connect(hi); hi.connect(hp); hp.connect(vol); vol.connect(ctx.destination);
    /* echo: fed after the deck volume, so when the crossfader cuts the deck the echoes keep ringing out */
    esend = ctx.createGain(); esend.gain.value = 0; dly = ctx.createDelay(2); dly.delayTime.value = 0.375;
    fbk = ctx.createGain(); fbk.gain.value = 0.5; wet = ctx.createGain(); wet.gain.value = 0.8;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 3500;
    vol.connect(esend); esend.connect(dly); dly.connect(tone); tone.connect(fbk); fbk.connect(dly); tone.connect(wet); wet.connect(ctx.destination);
    src.connect(an);
    applyEq();
    v.addEventListener('volumechange', syncVol);
    watchVolume();
    if (sinkLabel) await route(sinkLabel);
    return null;
  }

  /* Browsers differ on whether the player's own volume still applies after Web Audio takes over.
     Watch for sound while the player is at zero volume; if it gets through, apply the volume here. */
  function syncVol() { if (vol) vol.gain.value = manualVol ? (video.muted ? 0 : video.volume) : 1; }
  function watchVolume() {
    const buf = new Float32Array(an.fftSize);
    const t = setInterval(() => {
      if (!video || manualVol) return clearInterval(t);
      if (video.paused || !(video.muted || video.volume < 0.02)) return;
      an.getFloatTimeDomainData(buf);
      let s = 0; for (const x of buf) s += x * x;
      if (Math.sqrt(s / buf.length) > 0.01) { manualVol = true; syncVol(); clearInterval(t); }
    }, 300);
  }

  function applyEq() {
    if (!lo) return;
    const t = ctx.currentTime;
    lo.gain.setTargetAtTime(eq.low, t, 0.03);
    mi.gain.setTargetAtTime(eq.mid, t, 0.03);
    hi.gain.setTargetAtTime(eq.high, t, 0.03);
  }

  async function route(label) {
    sinkLabel = label || '';
    let id = '';
    if (sinkLabel) {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
      if (!outs.some(d => d.label)) return 'no-permission';
      const dev = outs.find(d => d.label === sinkLabel);
      if (!dev) return 'not-found';
      id = dev.deviceId;
    }
    try {
      if (ctx && src && ctx.setSinkId) await ctx.setSinkId(id);
      else { const v = document.querySelector('video'); if (!v) return 'no-video'; await v.setSinkId(id); }
    } catch (e) { return 'sink-failed: ' + (e && e.message || e); }
    return null;
  }

  /* BPM: low-band energy onsets, then autocorrelation over 70 to 180 BPM. */
  let measuring = false;
  async function measure(seconds) {
    if (measuring) return { err: 'busy' };
    const e = await ensure(); if (e) return { err: e };
    measuring = true;
    try {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
      const N = 256, proc = ctx.createScriptProcessor(N, 1, 1), mute = ctx.createGain(); mute.gain.value = 0;
      const en = []; let silent = 0, t0p = null, got = 0, vt0 = null;
      proc.onaudioprocess = ev => {
        if (video.paused) return;
        const d = ev.inputBuffer.getChannelData(0); let s = 0;
        for (let k = 0; k < d.length; k++) s += d[k] * d[k];
        if (t0p == null) { t0p = ev.playbackTime; vt0 = video.currentTime; }
        // place each block by its own clock time, so a skipped callback leaves a gap instead of shifting the beat
        en[Math.round((ev.playbackTime - t0p) * ctx.sampleRate / N)] = s; got++; if (s < 1e-7) silent++;
      };
      src.connect(lp); lp.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      const need = Math.ceil(seconds * ctx.sampleRate / N), t0 = Date.now();
      while (en.length < need && Date.now() - t0 < (seconds + 20) * 1000) await new Promise(r => setTimeout(r, 250));
      proc.onaudioprocess = null; try { src.disconnect(lp); proc.disconnect(); } catch (x) {}
      if (got < need * 0.5) return { err: 'not-playing' };
      if (silent > got * 0.8) return { err: 'silent' };
      for (let k = 0; k < en.length; k++) if (en[k] === undefined) en[k] = k ? en[k - 1] : 0;
      const hop = N / ctx.sampleRate;
      const le = en.map(v => Math.log(1 + 1e3 * v));
      const on = le.map((v, k) => k ? Math.max(0, v - le[k - 1]) : 0);
      const m = on.reduce((a, b) => a + b, 0) / on.length; const o = on.map(v => v - m);
      const lagOf = b => 60 / (b * hop), L1 = Math.floor(lagOf(180)), L2 = Math.ceil(lagOf(70));
      const r = [];
      for (let L = L1; L <= L2; L++) { let s = 0; for (let k = L; k < o.length; k++) s += o[k] * o[k - L]; r[L] = s / (o.length - L); }
      let best = L1, bs = -Infinity;
      for (let L = L1; L <= L2; L++) { const bpm = 60 / (L * hop), w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.9, 2)); const sc = r[L] * w; if (sc > bs) { bs = sc; best = L; } }
      let Lf = best;
      if (best > L1 && best < L2) { const a = r[best - 1], b = r[best], c = r[best + 1], den = a - 2 * b + c; if (den) Lf = best + 0.5 * (a - c) / den; }
      /* beat position: the offset whose comb of beats collects the most onset energy */
      let bp = 0, bv = -Infinity; const Lr = Math.max(1, Math.round(Lf));
      for (let ph = 0; ph < Lr; ph++) { let sc = 0; for (let t = ph; t < on.length; t += Lf) { const k = Math.round(t); sc += on[k] + 0.5 * ((on[k - 1] || 0) + (on[k + 1] || 0)); } if (sc > bv) { bv = sc; bp = ph; } }
      const anchor = vt0 != null ? Math.max(0, vt0 + bp * hop - (ctx.outputLatency || 0)) : null;
      return { bpm: Math.round(600 / (Lf * hop)) / 10, anchor };
    } finally { measuring = false; }
  }

  window.addEventListener('message', async ev => {
    if (ev.origin !== top || !ev.data || ev.data.ytmx !== 'cmd') return;
    const m = ev.data;
    if (m.cmd === 'eq') { eq = { low: +m.low || 0, mid: +m.mid || 0, high: +m.high || 0 }; const e = await ensure(); applyEq(); send({ type: 'eq', err: e }); }
    if (m.cmd === 'route') { await ensure(); const r = await route(m.label); send({ type: 'route', label: m.label, err: r }); }
    if (m.cmd === 'bpm') { send({ type: 'bpm-start', id: m.id }); const r = await measure(m.seconds || 14); send(Object.assign({ type: 'bpm', id: m.id }, r)); }
    if (m.cmd === 'fx') { const e = await ensure(); if (!e && hp) { const t = ctx.currentTime, f = Math.max(10, Math.min(8000, +m.hp || 10)), r = Math.max(0.01, +m.ramp || 0.05); hp.frequency.cancelScheduledValues(t); hp.frequency.setValueAtTime(hp.frequency.value, t); hp.frequency.exponentialRampToValueAtTime(f, t + r); } send({ type: 'fx', err: e }); }
    if (m.cmd === 'echo') { const e = await ensure(); if (!e && esend) { const t = ctx.currentTime; if (m.time) dly.delayTime.setValueAtTime(Math.max(0.05, Math.min(1.5, +m.time)), t); fbk.gain.setValueAtTime(Math.max(0, Math.min(0.85, +m.fb || 0.5)), t); esend.gain.setTargetAtTime(m.on ? 1 : 0, t, 0.02); } send({ type: 'echo', err: e }); }
    if (m.cmd === 'ping') send({ type: 'hello', version: '1.5.0', on: !!src });
  });
  send({ type: 'hello', version: '1.5.0', on: false });
})();
