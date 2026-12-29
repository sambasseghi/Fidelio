// Sounds for film packs, the collection and the market. All made in the browser, no sound files.
// Everything is in D major, the same key as the lobby music. The tear and the burst of light
// live in packs.js. A "scene" is one opening: cut() silences whatever it still had to play.
export function makePackSound(getCtx, getVol) {
  let C = null, master, verb, scene = null, buf = {}, reelNode = null;
  const rnd = (a, b) => a + Math.random() * (b - a), any = l => l[Math.floor(Math.random() * l.length)];
  const N = n => 440 * Math.pow(2, (n - 69) / 12); // note numbers: 62 is D above middle C

  /* ---------- the desk ---------- */
  function build() {
    master = C.createGain();
    const shelf = C.createBiquadFilter(), comp = C.createDynamicsCompressor(), clip = C.createWaveShaper(), curve = new Float32Array(2049);
    shelf.type = "highshelf"; shelf.frequency.value = 7500; shelf.gain.value = -3;
    comp.threshold.value = -13; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = .004; comp.release.value = .2;
    for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < .7 ? a : .7 + .27 * Math.tanh((a - .7) / .27)); }
    clip.curve = curve;
    master.connect(shelf); shelf.connect(comp); comp.connect(clip); clip.connect(C.destination);
    // a small picture house: a few early echoes, then a warm tail that loses its top end
    const len = Math.floor(C.sampleRate * 2.8), ir = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) { const t = i / C.sampleRate, k = Math.max(.06, .75 * Math.exp(-t * 2.1)); lp += k * ((Math.random() * 2 - 1) - lp); d[i] = t < .014 ? 0 : lp * Math.exp(-t * 2.7) * Math.min(1, (t - .014) * 60); }
      for (let e = 0; e < 7; e++) d[Math.floor(C.sampleRate * (.012 + e * .0085 + Math.random() * .006))] += (.9 - e * .1) * (Math.random() < .5 ? -1 : 1);
    }
    verb = C.createConvolver(); verb.buffer = ir; const wet = C.createGain(); wet.gain.value = .9; verb.connect(wet); wet.connect(master);
    buf = {}; scene = null;
  }
  function on() {
    const c = getCtx(); if (!c) return false;
    if (C !== c) { C = c; build(); }
    master.gain.value = getVol();
    if (!scene) { scene = { dry: C.createGain(), send: C.createGain() }; scene.dry.connect(master); scene.send.connect(verb); }
    return true;
  }
  const S = f => (...a) => { try { if (on()) f(C.currentTime + .008, ...a); } catch (e) {} };
  function cut(fade = .09) {
    if (!C || !scene) return; const s = scene; scene = null; reelNode = null;
    [s.dry, s.send].forEach(g => { g.gain.setTargetAtTime(0, C.currentTime, fade / 3); setTimeout(() => g.disconnect(), 700); });
  }
  // sends a sound out with a place left to right and an amount of room
  function out(node, pan = 0, rev = .15) {
    let n = node; if (pan && C.createStereoPanner) { n = C.createStereoPanner(); n.pan.value = pan; node.connect(n); }
    n.connect(scene.dry); if (rev) { const g = C.createGain(); g.gain.value = rev; n.connect(g); g.connect(scene.send); }
  }
  const env = (p, at, a, peak, dur) => { p.value = 0; p.setValueAtTime(.0001, at); p.exponentialRampToValueAtTime(Math.max(peak, .0002), at + a); p.exponentialRampToValueAtTime(.0001, at + Math.max(dur, a + .01)); };

  /* ---------- the instruments ---------- */
  function osc(at, { f, to, slide, dur, g, a = .004, type = "sine", pan = 0, rev = .15, det = 0 }) {
    const o = C.createOscillator(), v = C.createGain(); o.type = type; o.detune.value = det;
    o.frequency.setValueAtTime(f, at); if (to) o.frequency.exponentialRampToValueAtTime(to, at + (slide || dur));
    env(v.gain, at, a, g, dur); o.connect(v); out(v, pan, rev); o.start(at); o.stop(at + dur + .05); return o;
  }
  // air, cloth and foil: filtered noise that can sweep, up then down if given two targets
  function air(at, { f, to, back, dur, g, a = .01, q = .8, type = "bandpass", pan = 0, panTo, rev = .12, src }) {
    if (!buf.white) { buf.white = C.createBuffer(1, C.sampleRate * 2, C.sampleRate); const d = buf.white.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const n = C.createBufferSource(), b = C.createBiquadFilter(), v = C.createGain(); n.buffer = src || buf.white; n.loop = true;
    b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, at); if (to) b.frequency.exponentialRampToValueAtTime(to, at + (back ? dur * .5 : dur)); if (back) b.frequency.exponentialRampToValueAtTime(back, at + dur);
    env(v.gain, at, a, g, dur); n.connect(b); b.connect(v);
    if (panTo != null && C.createStereoPanner) { const p = C.createStereoPanner(); p.pan.setValueAtTime(pan, at); p.pan.linearRampToValueAtTime(panTo, at + dur); v.connect(p); out(p, 0, rev); } else out(v, pan, rev);
    n.start(at, Math.random() * (n.buffer.duration * .6)); n.stop(at + dur + .05); return { n, b, v };
  }
  // bells, glass and metal: one tone bending another, which is what makes it ring
  function bell(at, { f, dur, g, ratio = 3.5, bend = 1.6, a = .002, pan = 0, rev = .35 }) {
    const c = C.createOscillator(), m = C.createOscillator(), mg = C.createGain(), v = C.createGain();
    c.frequency.value = f; m.frequency.value = f * ratio; mg.gain.setValueAtTime(f * bend, at); mg.gain.exponentialRampToValueAtTime(f * .01, at + dur * .45);
    m.connect(mg); mg.connect(c.frequency); env(v.gain, at, a, g, dur); c.connect(v); out(v, pan, rev);
    c.start(at); m.start(at); c.stop(at + dur + .05); m.stop(at + dur + .05);
  }
  const pluck = (at, o) => { bell(at, { ratio: 2, bend: 1.1, dur: .7, rev: .25, ...o }); osc(at, { f: o.f * .5, dur: .25, g: o.g * .35, pan: o.pan, rev: .1 }); };
  // a deep hit with a click on the front so small speakers show it too
  function boom(at, { f = 96, to = 40, dur = .9, g = .5, rev = .2, click = .12 }) {
    osc(at, { f, to, slide: dur * .3, dur, g: g * .62, a: .003, rev }); osc(at, { f: f * 3.1, to: to * 3.2, slide: .16, dur: dur * .42, g: g * .5, type: "triangle", rev });
    if (click) air(at, { f: 1500, to: 300, dur: .06, g: click, a: .001, q: .6, rev });
  }
  function drum(at, { f, g, dur = 1.1 }) { // kettle drum
    osc(at, { f: f * 1.12, to: f, slide: .07, dur, g: g * .7, rev: .35 }); [[1.5, .6, .8], [1.98, .5, .7], [2.44, .32, .5], [3.0, .2, .4]].forEach(([r, v, d]) => osc(at, { f: f * r, dur: dur * d, g: g * v, rev: .3 }));
    air(at, { f: 700, to: 200, dur: .07, g: g * .5, a: .001, rev: .3 });
  }
  // trumpets and horns: detuned saws with a filter that opens as they're blown
  function brass(at, notes, dur, g, bright = 1) {
    const lp = C.createBiquadFilter(), v = C.createGain(); lp.type = "lowpass"; lp.Q.value = .9;
    lp.frequency.setValueAtTime(380, at); lp.frequency.exponentialRampToValueAtTime(3400 * bright, at + .055); lp.frequency.exponentialRampToValueAtTime(1700 * bright, at + Math.max(.12, dur * .5)); lp.frequency.exponentialRampToValueAtTime(700, at + dur + .1);
    v.gain.value = 0; v.gain.setValueAtTime(.0001, at); v.gain.exponentialRampToValueAtTime(g, at + .035); v.gain.setTargetAtTime(g * .72, at + .05, .09); v.gain.setTargetAtTime(0, at + dur, .07);
    const vib = C.createOscillator(), vg = C.createGain(); vib.frequency.value = 5.3; vg.gain.setValueAtTime(0, at); vg.gain.linearRampToValueAtTime(dur > .5 ? 9 : 0, at + dur); vib.connect(vg); vib.start(at); vib.stop(at + dur + .5);
    notes.forEach(n => [-7, 0, 8].forEach(d => { const o = C.createOscillator(), og = C.createGain(); o.type = "sawtooth"; o.frequency.value = N(n); o.detune.value = d + rnd(-2, 2); og.gain.value = .32 / Math.sqrt(notes.length); vg.connect(o.detune); o.connect(og); og.connect(lp); o.start(at); o.stop(at + dur + .5); }));
    lp.connect(v); out(v, 0, .32);
  }
  // strings: many soft saws, for the chords that sit underneath
  function strings(at, notes, dur, g, { a = .25, top = 1500, trem = 0, rev = .4, end = .3 } = {}) {
    const lp = C.createBiquadFilter(), v = C.createGain(); lp.type = "lowpass"; lp.frequency.setValueAtTime(top * .4, at); lp.frequency.linearRampToValueAtTime(top, at + dur * .8);
    v.gain.value = 0; v.gain.setValueAtTime(.0001, at); v.gain.linearRampToValueAtTime(g, at + a); v.gain.setValueAtTime(g, at + Math.max(a, dur - end)); v.gain.linearRampToValueAtTime(.0001, at + dur);
    const w = C.createGain(); if (trem) { const l = C.createOscillator(), lg = C.createGain(); l.frequency.value = trem; lg.gain.value = .35; w.gain.value = .65; l.connect(lg); lg.connect(w.gain); l.start(at); l.stop(at + dur + .1); }
    notes.forEach((n, i) => [-9, 9].forEach((d, k) => { const o = C.createOscillator(), og = C.createGain(); o.type = "sawtooth"; o.frequency.value = N(n); o.detune.value = d + rnd(-3, 3); og.gain.value = .3 / Math.sqrt(notes.length); o.connect(og); let e = og; if (C.createStereoPanner) { e = C.createStereoPanner(); e.pan.value = (k ? 1 : -1) * (.2 + .1 * i); og.connect(e); } e.connect(lp); o.start(at); o.stop(at + dur + .1); }));
    lp.connect(w); w.connect(v); out(v, 0, rev);
  }
  // a choir singing "ah": saws through the three peaks a mouth makes
  function choir(at, notes, dur, g, a = .35) {
    const mix = C.createGain(), v = C.createGain(); mix.gain.value = 1;
    notes.forEach((n, i) => [-11, 0, 12].forEach((d, k) => { const o = C.createOscillator(), og = C.createGain(), l = C.createOscillator(), lg = C.createGain(); o.type = "sawtooth"; o.frequency.value = N(n); o.detune.value = d; l.frequency.value = rnd(4.4, 6); lg.gain.value = rnd(7, 15); l.connect(lg); lg.connect(o.detune); og.gain.value = .3 / Math.sqrt(notes.length); o.connect(og); og.connect(mix); const s = at + rnd(0, .06) * k; o.start(s); l.start(s); o.stop(at + dur + .2); l.stop(at + dur + .2); }));
    [[720, 7, 1], [1180, 9, .62], [2750, 11, .3], [320, 1, .28]].forEach(([f, q, w]) => { const b = C.createBiquadFilter(), bg = C.createGain(); b.type = "bandpass"; b.frequency.value = f; b.Q.value = q; bg.gain.value = w * 2.1; mix.connect(b); b.connect(bg); bg.connect(v); });
    v.gain.value = 0; v.gain.setValueAtTime(.0001, at); v.gain.linearRampToValueAtTime(g, at + a); v.gain.setValueAtTime(g, at + dur * .5); v.gain.exponentialRampToValueAtTime(.0001, at + dur); out(v, 0, .6);
  }
  function crash(at, g, dur = 2.4) { air(at, { f: 5200, type: "highpass", q: .4, dur, g, a: .002, rev: .3 }); air(at, { f: 3300, dur: dur * .6, g: g * .7, a: .002, q: .5, rev: .3 }); [3127, 4211, 5333, 6421].forEach((f, i) => osc(at, { f: f * rnd(.98, 1.02), dur: dur * .4, g: g * .05, type: "square", pan: i % 2 ? .5 : -.5, rev: .3 })); }
  // a cymbal played backwards: it grows and then stops dead
  function swell(at, dur, g, top = 6500) { const n = air(at, { f: 1800, to: top, dur: dur + .1, g: .0002, q: .5, rev: .08 }); n.v.gain.cancelScheduledValues(0); n.v.gain.value = 0; n.v.gain.setValueAtTime(.0001, at); n.v.gain.exponentialRampToValueAtTime(g, at + dur); n.v.gain.linearRampToValueAtTime(0, at + dur + .02); }
  // one coin is a handful of tones that don't agree with each other
  function coin(at, g = .1, pan = 0) { const f = rnd(2500, 3300); [[1, 1, .3], [1.48, .7, .24], [2.09, .5, .16], [2.71, .3, .1]].forEach(([r, v, d]) => osc(at, { f: f * r, dur: d * rnd(.8, 1.3), g: g * v, a: .001, pan, rev: .14 })); air(at, { f: 6500, type: "highpass", dur: .012, g: g * .8, a: .001, pan }); }
  const coins = (at, n, over, g = .07) => { for (let i = 0; i < n; i++) coin(at + over * Math.pow(i / n, 1.25) + rnd(0, .025), g * rnd(.5, 1), rnd(-.6, .6)); };
  // a card: a crisp edge and a little body. Hard ones land on the table
  function card(at, { g = .16, pan = 0, hard = 0, hi = 1 } = {}) { air(at, { f: 3800 * hi * rnd(.92, 1.08), to: 2000 * hi, dur: .035, g, a: .001, q: .7, pan, rev: .08 }); air(at + .012, { f: 6200, type: "highpass", dur: .016, g: g * .5, a: .001, pan, rev: .05 }); if (hard) { osc(at + .004, { f: 210, to: 120, dur: .09, g: hard, pan, rev: .12 }); air(at + .004, { f: 620, dur: .04, g: hard * .5, a: .001, q: 1.2, pan, rev: .1 }); } }
  // something spinning in the air: whooshes that slow down with it
  function spin(at, turns, dur, g) { for (let i = 0; i < turns; i++) { const k = i / turns, s = at + dur * (1 - Math.pow(1 - k, .42)) * .8, d = .1 + .24 * k; air(s, { f: 900 - 300 * k, to: 2400 - 1000 * k, back: 600, dur: d * 1.5, g: g * (1 - k * .55), a: d * .5, q: 1.1, pan: i % 2 ? .55 : -.55, panTo: i % 2 ? -.55 : .55, rev: .2 }); } }
  const sparkle = (at, n, over, g, notes = [74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98]) => { for (let i = 0; i < n; i++) bell(at + over * i / n + rnd(0, .02), { f: N(any(notes)), dur: rnd(.5, 1.2), g: g * rnd(.4, 1) * (1 - i / n * .6), ratio: 3.01, bend: .8, pan: rnd(-.9, .9), rev: .5 }); };

  /* ---------- longer recordings, worked out once ---------- */
  const sr = () => C.sampleRate, make = (secs, chans, f) => { const b = C.createBuffer(chans, Math.floor(sr() * secs), sr()); for (let ch = 0; ch < chans; ch++) f(b.getChannelData(ch), ch); return b; };
  // short bursts dropped in at random, each ringing at its own pitch
  const drops = (d, rate, amp, len, lo, hi) => { const n = d.length / sr() * rate; for (let i = 0; i < n; i++) { const s = Math.floor(Math.random() * (d.length - 2000)), L = Math.floor(sr() * len * rnd(.6, 1.5)), w = 2 * Math.PI * rnd(lo, hi) / sr(), r = .93, v = amp * Math.pow(Math.random(), 2); let y1 = 0, y2 = 0; for (let k = 0; k < L && s + k < d.length; k++) { const y = (Math.random() * 2 - 1) * Math.exp(-k / L * 5) + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y; d[s + k] += y * v; } } let e = 0; for (const v of d) e += v * v; const k = .16 / Math.sqrt(e / d.length + 1e-9); for (let i = 0; i < d.length; i++) d[i] = .8 * Math.tanh(d[i] * k); };
  const foil = () => buf.foil = buf.foil || make(1.6, 1, d => drops(d, 260, .5, .006, 2800, 9000));
  const claps = () => buf.claps = buf.claps || make(3.6, 2, d => drops(d, 420, .3, .011, 850, 2300));
  const fire = () => buf.fire = buf.fire || make(2, 2, d => { drops(d, 60, 1, .005, 900, 6000); });
  // a projector: the claw clicks each frame down over a motor's hum
  const reel = () => buf.reel = buf.reel || make(1, 1, d => { for (let i = 0; i < d.length; i++) { const t = i / sr(), p = (t * 18) % 1, q = (t * 18 + .46) % 1; d[i] = .10 * Math.sin(2 * Math.PI * 100 * t) + .05 * Math.sin(2 * Math.PI * 200 * t + 1) + (Math.random() * 2 - 1) * (.5 * Math.exp(-p * 26) + .22 * Math.exp(-q * 34) + .02) + .3 * Math.sin(2 * Math.PI * 1700 * t) * Math.exp(-p * 40) + .16 * Math.sin(2 * Math.PI * 330 * t) * Math.exp(-p * 14); } });
  const warm = () => setTimeout(S(() => { foil(); claps(); fire(); reel(); }), 60);
  const play = (at, b, { g, dur, a = .02, f = 0, type = "highpass", pan = 0, rev = .2, rate = 1, loop = false }) => { const n = C.createBufferSource(), v = C.createGain(); n.buffer = b; n.loop = loop; n.playbackRate.value = rate; let e = n; if (f) { e = C.createBiquadFilter(); e.type = type; e.frequency.value = f; n.connect(e); } v.gain.value = 0; v.gain.setValueAtTime(.0001, at); v.gain.linearRampToValueAtTime(g, at + a); v.gain.setValueAtTime(g, at + Math.max(a, dur * .45)); v.gain.linearRampToValueAtTime(.0001, at + dur); e.connect(v); out(v, pan, rev); n.start(at, loop ? 0 : Math.random() * Math.max(0, b.duration - dur)); n.stop(at + dur + .05); return { n, v }; };

  // the walk up to a big card: B minor, G, A, so the card itself lands home on D
  const STEP = [{ bass: 35, ch: [59, 62, 66] }, { bass: 31, ch: [59, 62, 67] }, { bass: 33, ch: [61, 64, 69] }];
  const step = (i, n) => STEP[Math.min(2, Math.max(0, 3 - n + i))];

  return {
    warm, cut,
    /* ---------- around the window ---------- */
    tab: S(t => { [0, .032, .06].forEach((d, i) => card(t + d, { g: .15 + i * .05, pan: -.25 + i * .25, hi: .9 + i * .1 })); osc(t + .062, { f: 330, to: 240, dur: .06, g: .09, rev: .08 }); }),
    lift: S(t => { card(t, { g: .26 }); air(t, { f: 700, to: 2400, dur: .14, g: .1, a: .05, rev: .12 }); pluck(t + .03, { f: N(78), g: .06, dur: .4 }); }),
    put: S(t => { air(t, { f: 1800, to: 600, dur: .1, g: .08, a: .03 }); card(t + .06, { g: .24, hard: .2, hi: .85 }); }),
    add: S((t, n) => { card(t, { g: .12, hard: .08 }); pluck(t + .012, { f: N([74, 76, 78, 81, 83, 86][Math.min(n, 5)]), g: .085, dur: .5 }); }),
    remove: S(t => { card(t, { g: .2, hi: .8 }); pluck(t + .01, { f: N(69), g: .08, dur: .3 }); }),
    arm: S(t => { pluck(t, { f: N(74), g: .07, dur: .3 }); pluck(t + .085, { f: N(81), g: .08, dur: .45 }); }),
    /* ---------- the market ---------- */
    list: S(t => { card(t, { g: .14, hard: .2 }); air(t + .03, { f: 900, to: 3000, dur: .2, g: .05, a: .08, pan: -.3, panTo: .4 }); [[86, 0], [93, .012]].forEach(([n, d]) => bell(t + .2 + d, { f: N(n), dur: 1.3, g: .085, ratio: 2.76, bend: 1.2, rev: .4 })); }),
    send: S(t => { card(t, { g: .12 }); air(t + .02, { f: 500, to: 3200, dur: .38, g: .12, a: .14, q: 1, pan: -.5, panTo: .8, rev: .25 }); [74, 81].forEach((n, i) => pluck(t + .2 + i * .1, { f: N(n), g: .09, pan: .1 + i * .3 })); }),
    // a proper till: the drawer, the bell, then the money
    buy: S(t => { osc(t, { f: 150, to: 80, dur: .1, g: .3 }); air(t, { f: 1300, dur: .05, g: .2, a: .001, q: 1.5 }); air(t + .06, { f: 420, to: 1100, dur: .13, g: .14, a: .05, q: 1.4 }); air(t + .185, { f: 2100, dur: .035, g: .2, a: .001, q: 1.6 }); [[2093, 0], [2637, .008]].forEach(([f, d]) => bell(t + .19 + d, { f, dur: 1.5, g: .11, ratio: 2.41, bend: .7, rev: .3 })); coins(t + .26, 11, .5, .065); }),
    deal: S(t => { card(t, { g: .16, pan: -.6 }); air(t, { f: 700, to: 2600, dur: .24, g: .08, a: .08, pan: -.7, panTo: .7 }); card(t + .1, { g: .16, pan: .6 }); air(t + .1, { f: 700, to: 2600, dur: .24, g: .08, a: .08, pan: .7, panTo: -.7 }); card(t + .32, { g: .14, hard: .22 }); [62, 69, 74, 78, 81].forEach((n, i) => pluck(t + .32 + i * .045, { f: N(n), g: .1, dur: 1.1, pan: -.4 + i * .2, rev: .4 })); coins(t + .5, 5, .3, .045); }),
    home: S(t => { air(t, { f: 2600, to: 600, dur: .22, g: .08, a: .1, pan: .7, panTo: 0 }); card(t + .19, { g: .13, hard: .18, hi: .85 }); pluck(t + .2, { f: N(74), g: .05, dur: .4 }); }),
    no: S(t => { card(t, { g: .1, hard: .12, hi: .75 }); pluck(t + .03, { f: N(69), g: .07, dur: .35 }); pluck(t + .14, { f: N(64), g: .07, dur: .5 }); }),
    spend: S(t => { [0, .07, .13].forEach((d, i) => coin(t + d, .085, -.3 + i * .3)); air(t + .1, { f: 1500, to: 500, dur: .12, g: .05, a: .03 }); }),

    /* ---------- the pack ---------- */
    arrive: S(t => { air(t, { f: 2400, to: 320, dur: .44, g: .17, a: .2, q: .9, pan: .35, panTo: 0, rev: .2 }); boom(t + .36, { f: 120, to: 52, dur: .3, g: .34, click: .06 }); play(t + .33, foil(), { g: .32, dur: .5, a: .01, f: 2200, rev: .1 }); }),
    // the card sliding up out of the foil, the wrapper dropping away, the card settling
    rise: S((t, tier) => {
      const big = tier !== "bronze" && tier !== "silver";
      play(t, foil(), { g: .32, dur: .9, a: .25, f: 3000, rev: .12 }); air(t, { f: 480, to: 2900, dur: .98, g: .1, a: .6, q: 1, rev: .25 });
      [62, 66, 69, 74, 78, 81, 86].forEach((n, i) => bell(t + .12 + i * .1, { f: N(n), dur: 1.1, g: .028 + i * .006, ratio: 2, bend: .5, pan: -.5 + i * .16, rev: .5 }));
      strings(t, big ? [50, 57, 62, 66] : [50, 57], 1.6, big ? .11 : .055, { a: .8, top: 1700 });
      air(t + .92, { f: 1700, to: 180, dur: .5, g: .16, a: .16, q: .8, rev: .2 }); card(t + 1.6, { g: .08, hard: .13, hi: .8 });
    }),
    flip: S(t => { air(t, { f: 420, to: 2700, back: 700, dur: .42, g: .5, a: .17, q: 1, pan: -.6, panTo: .6, rev: .2 }); card(t + .27, { g: .5, hard: .3 }); }),
    // each kind of card has its own voice
    reveal: S((t, tier) => {
      if (tier === "bronze") { boom(t, { f: 130, to: 65, dur: .32, g: .26, click: .07 }); [62, 69, 74].forEach((n, i) => pluck(t + i * .075, { f: N(n), g: .2 - i * .025, dur: 1.05, pan: -.2 + i * .2 })); }
      else if (tier === "silver") { boom(t, { f: 120, to: 60, dur: .42, g: .28, click: .08 }); [74, 78, 81, 86].forEach((n, i) => bell(t + i * .062, { f: N(n), dur: 1.8, g: .14, ratio: 3.5, bend: .9, pan: -.45 + i * .3, rev: .5 })); strings(t, [50, 57, 62, 66], 1.5, .06, { a: .06, end: 1.1, top: 1800 }); air(t, { f: 7000, type: "highpass", dur: .9, g: .025, a: .01, rev: .4 }); }
      else if (tier === "gold") { boom(t, { f: 105, to: 38, dur: 1.1, g: .5, click: .14 }); crash(t, .075, 1.9); [62, 66, 69, 74, 78, 81, 86, 90].forEach((n, i) => bell(t + i * .042, { f: N(n), dur: 2.3, g: .085, ratio: 2.76, bend: 1, pan: -.6 + i * .17, rev: .5 })); brass(t + .01, [50, 57, 62, 66, 69], 1.15, .17, .8); coins(t + .22, 18, 1.15, .06); sparkle(t + .5, 12, 1.1, .035); }
      else if (tier === "legend") { boom(t, { f: 100, to: 36, dur: 1.3, g: .55, click: .16 }); drum(t, { f: N(38), g: .3 }); crash(t, .11, 2.8); brass(t, [50, 57, 62, 66, 69], .2, .22); brass(t + .24, [55, 59, 62, 67, 71], .2, .22); brass(t + .48, [50, 57, 62, 66, 69, 74, 78], 1.7, .26); drum(t + .48, { f: N(38), g: .34 }); play(t + .3, claps(), { g: .42, dur: 3, a: .5, rev: .3 }); sparkle(t + .6, 16, 1.6, .035); }
      else { boom(t, { f: 118, to: 32, dur: 2.2, g: .62, click: .2 }); crash(t, .1, 3); choir(t, [50, 57, 62, 66, 69, 76], 3.6, .3, .12); sparkle(t + .05, 34, 2.6, .055); }
    }),
    // after a big opening the card slides up into place. Two taps if you already had it
    settle: S((t, dup) => { air(t, { f: 600, to: 1900, dur: .36, g: .06, a: .16, rev: .2 }); card(t + .36, { g: .1, hard: .14, hi: .85 }); if (dup) card(t + .47, { g: .1, hard: .12, hi: .95, pan: .2 }); }),
    // Gold's three clues: a deep drum, held strings that climb, and a swell into the turn
    clue: S((t, i, n) => { const s = step(i, n), last = i === n - 1; boom(t, { f: 98, to: 44, dur: .7, g: .46, click: .13 }); drum(t, { f: N(s.bass + 12), g: .16, dur: .8 }); air(t, { f: 900, to: 300, dur: .35, g: .08, a: .003, rev: .4 }); strings(t, [s.bass + 12, ...s.ch, s.ch[0] + 12], last ? 1.28 : 1.1, .3 + i * .05, { a: .3, trem: 11, top: 1500 + i * 500, end: .12 }); bell(t + .02, { f: N(s.ch[2] + 12), dur: 1.3, g: .11, rev: .5 }); bell(t + .1, { f: N(s.ch[1] + 24), dur: 1, g: .05, pan: .4, rev: .5 }); if (last) swell(t + .25, 1.36, .15); }),

    /* ---------- Legend: opening night ---------- */
    curtainClose: S(t => { [[-1, 0], [1, .03]].forEach(([p, d]) => { air(t + d, { f: 260, to: 900, back: 300, dur: .78, g: .5, a: .36, q: .6, pan: p * .9, panTo: p * .1, rev: .15 }); air(t + d, { f: 2600, to: 1500, dur: .7, g: .11, a: .3, q: .6, pan: p * .9, panTo: p * .1 }); }); for (let i = 0; i < 9; i++) osc(t + .05 + i * .065, { f: rnd(2300, 3600), dur: .05, g: .014, pan: i % 2 ? .5 : -.5, rev: .25 }); boom(t + .7, { f: 82, to: 38, dur: .7, g: .46, click: .08 }); strings(t + .62, [57, 64, 69, 76], 1.05, .13, { a: .4, top: 2200 }); }), // the orchestra finds its A
    credit: S((t, i, n) => { const s = step(i, n); drum(t, { f: N(s.bass + 12), g: .4 }); boom(t, { f: 90, to: 42, dur: .5, g: .3, click: .1 }); brass(t, [s.bass + 12, ...s.ch], .62, .3 + i * .04, .6 + i * .16); s.ch.concat(s.ch.map(x => x + 12)).forEach((x, k) => pluck(t + .06 + k * .045, { f: N(x), g: .075, dur: .9, pan: -.6 + k * .24, rev: .45 })); }),
    roll: S((t, d) => { const n = Math.floor(d / .034); for (let i = 0; i < n; i++) { const k = i / n; air(t + i * .034 + rnd(0, .005), { f: 1900 + 700 * k, dur: .055, g: .05 + .34 * k * k, a: .001, q: .5, pan: i % 2 ? .12 : -.12, rev: .14 }); osc(t + i * .034, { f: 190, to: 150, dur: .04, g: .02 + .13 * k * k, rev: .08 }); if (i % 3 === 0) osc(t + i * .034, { f: N(33), dur: .16, g: .03 + .16 * k * k, rev: .2 }); } swell(t, d - .03, .26, 8000); }),
    fanfare: S(t => {
      boom(t, { f: 104, to: 36, dur: 1.3, g: .55, click: .18 }); crash(t, .13, 3); drum(t, { f: N(38), g: .4 });
      [[-1], [1]].forEach(([p]) => air(t, { f: 420, to: 1500, dur: .7, g: .2, a: .06, q: .6, pan: p * .1, panTo: p * .95 }));
      brass(t, [50, 57, 62, 66], .3, .17, .8); [[69, 0, .13], [69, .17, .09], [69, .29, .09], [74, .41, .3], [78, .75, .28], [81, 1.07, 1.75]].forEach(([n, d, l]) => brass(t + d, [n, n - 12], l, .15, 1.25));
      brass(t + .41, [50, 57, 62, 66], .3, .15, .8); brass(t + .75, [43, 55, 59, 62], .3, .17, .8); brass(t + 1.07, [38, 50, 57, 62, 66, 74], 1.75, .24, 1);
      drum(t + .41, { f: N(38), g: .24 }); drum(t + .75, { f: N(43), g: .26 }); drum(t + 1.07, { f: N(38), g: .42, dur: 1.6 }); crash(t + 1.07, .1, 2.6); boom(t + 1.07, { f: 90, to: 38, dur: 1, g: .36 });
      spin(t + .02, 3, 1.2, .1); play(t + .35, claps(), { g: .5, dur: 3.5, a: .7, rev: .35 }); sparkle(t + 1.1, 14, 1.3, .035);
    }),
    camera: S((t, pan = 0) => { air(t, { f: 4200, dur: .025, g: .55, a: .001, q: 1.2, pan, rev: .25 }); osc(t, { f: 900, to: 500, dur: .025, g: .04, pan }); air(t + .055, { f: 2500, dur: .035, g: .36, a: .001, q: 1.2, pan, rev: .25 }); osc(t + .01, { f: 5200, to: 7600, dur: .22, g: .006, pan, rev: .3 }); }),

    /* ---------- Mythic: the film that burns ---------- */
    blackout: S(t => { air(t, { f: 1900, dur: .03, g: .24, a: .001, q: 1.4, rev: .45 }); osc(t, { f: 170, to: 70, dur: .14, g: .4, rev: .4 }); osc(t + .02, { f: 230, to: 26, slide: .62, dur: .72, g: .11, type: "sawtooth", rev: .2 }); osc(t + .02, { f: 116, to: 24, slide: .62, dur: .7, g: .24, rev: .2 }); air(t + .05, { f: 2600, to: 120, dur: .6, g: .09, a: .02, q: .7, rev: .25 }); }),
    reel: S(t => { reelNode = play(t, reel(), { g: .7, dur: 6, a: .12, f: 6000, type: "lowpass", loop: true, rev: .1 }); reelNode.v.gain.cancelScheduledValues(t + .2); const r = reelNode.n.playbackRate; r.setValueAtTime(.35, t); r.linearRampToValueAtTime(1, t + .28); air(t, { f: 3800, type: "highpass", dur: 3.2, g: .012, a: .1, rev: 0 }); }),
    count: S((t, i) => { [1000, 2000].forEach((f, k) => osc(t, { f, dur: .1, g: k ? .05 : .26, a: .002, rev: .3 })); air(t, { f: 2200, dur: .025, g: .12, a: .001, q: .8 }); boom(t, { f: 74, to: 34, dur: .8, g: .4 + i * .08, click: .05 }); strings(t, [[38, 45, 57], [38, 45, 53, 57, 65], [38, 45, 53, 56, 65, 68]][i], 1.02, .2 + i * .09, { a: .45, trem: 7 + i * 3, top: 800 + i * 700, end: .06 }); }),
    // it jams, catches fire and builds, then stops dead just before the card
    burn: S(t => {
      if (reelNode) { const p = reelNode.n.playbackRate, v = reelNode.v.gain; p.cancelScheduledValues(t); p.setValueAtTime(1, t); p.linearRampToValueAtTime(.55, t + .12); p.setValueAtTime(.9, t + .13); p.exponentialRampToValueAtTime(.06, t + .62); v.setTargetAtTime(0, t + .45, .06); reelNode = null; }
      air(t, { f: 2400, dur: .05, g: .2, a: .001, q: 1.2, rev: .3 }); play(t + .1, fire(), { g: .8, dur: 1.02, a: .5, rev: .12 });
      const E = 1.1, grow = (v, g) => { v.gain.cancelScheduledValues(0); v.gain.value = 0; v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(g, t + E); v.gain.linearRampToValueAtTime(0, t + E + .02); };
      grow(air(t, { f: 160, to: 1500, dur: 1.2, g: .1, q: .5, rev: .04 }).v, .5); swell(t, E, .32, 9000);
      [38, 45, 50, 56, 62].forEach((n, i) => { const o = C.createOscillator(), v = C.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(N(n) * .5, t); o.frequency.exponentialRampToValueAtTime(N(n) * 2, t + E); grow(v, .1); o.connect(v); out(v, -.6 + i * .3, .03); o.start(t); o.stop(t + 1.2); });
    }),
    mythic: S(t => {
      boom(t, { f: 128, to: 31, dur: 2.7, g: .72, click: .24 }); boom(t + .03, { f: 62, to: 28, dur: 2, g: .3, click: 0 }); air(t, { f: 5200, to: 240, dur: 1.5, g: .26, a: .002, q: .4, rev: .4 }); crash(t, .11, 3.4);
      choir(t + .02, [50, 57, 62, 66, 69, 76], 4.6, .34, .16); strings(t, [38, 50, 57, 62], 4.2, .1, { a: .05, end: 2.4, top: 2400 });
      const up = [62, 66, 69, 74, 76, 78, 81, 86, 88, 90, 93, 98]; for (let i = 0; i < 40; i++) { const k = i % 22, n = up[k < 12 ? k : 22 - k] || 74; bell(t + .16 + i * .058, { f: N(n), dur: 1.3, g: .06 * (1 - i / 52), ratio: 3.01, bend: .9, pan: Math.sin(i * .7) * .85, rev: .55 }); }
      spin(t + .02, 7, 1.7, .16);
    }),
    // M, Y, T, H, I, C, each one struck on metal
    letter: S((t, i) => { const f = N([62, 66, 69, 74, 78, 81][i]); bell(t, { f, dur: .9, g: .13, ratio: 1.414, bend: 2.4, pan: -.6 + i * .24, rev: .4 }); bell(t, { f: f * 2, dur: .6, g: .04, ratio: 2.76, pan: -.6 + i * .24 }); boom(t, { f: 140, to: 60, dur: .22, g: .26, click: .1 }); }),
    crown: S(t => { boom(t, { f: 98, to: 36, dur: 1.4, g: .5, click: .12 }); crash(t, .09, 2.8); choir(t, [62, 69, 74, 78, 81], 3, .22, .1); brass(t, [50, 57, 62, 66, 69], 1.3, .14, .8); sparkle(t + .1, 26, 2.2, .05); }),
  };
}
