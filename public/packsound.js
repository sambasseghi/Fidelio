// Sounds for film packs, the collection and the market. Every one is a ready made recording from a free
// library (see sounds/CREDITS.txt). Nothing here is generated: this only loads the files and plays them on time.
// A "scene" is one opening: cut() fades out whatever is still playing and drops anything still to come.
const SMALL = ["slide1", "slide2", "slide3", "place1", "place2", "shove", "chip", "coins", "purse", "till", "swish", "whoosh", "thud", "takeout", "bronze", "silver"];
const BIG = ["gold", "drum1", "drum2", "drum3", "crash", "tension", "brass", "crowd", "camera", "curtain", "strings", "drumroll", "cymbalrise", "boom",
  "victory", "crash2", "crashrise", "powerdown", "beeps", "match", "fire", "braam", "sparkle", "hammer"];

export function makePackSound(getCtx, getVol) {
  let C = null, master = null, scene = null; const files = new Map();
  function load(n) {
    if (!files.has(n)) files.set(n, fetch(`/sounds/${n}.mp3`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => C.decodeAudioData(b)).then(b => { files.get(n).buf = b; }).catch(() => files.delete(n)));
    return files.get(n);
  }
  function on() {
    const c = getCtx(); if (!c) return false;
    if (C !== c) { C = c; files.clear(); scene = null; master = C.createGain(); const lim = C.createDynamicsCompressor(); lim.threshold.value = -6; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = .002; lim.release.value = .15; master.connect(lim); lim.connect(C.destination); }
    master.gain.value = getVol();
    if (!scene) { scene = C.createGain(); scene.connect(master); }
    return true;
  }
  // at: seconds from now. from, dur: which part of the recording. up, out: fades
  function play(n, { g = 1, at = 0, from = 0, dur, up = 0, out = .06, pan = 0 } = {}) {
    if (!scene) return; const f = load(n), into = scene, t = C.currentTime + at;
    const go = () => {
      if (into !== scene || !f.buf) return; const late = C.currentTime - t; if (late > .35) return; // too late to make sense
      const s = C.createBufferSource(), v = C.createGain(), t0 = Math.max(t, C.currentTime), d = Math.min(dur || 99, f.buf.duration - from);
      s.buffer = f.buf; v.gain.value = up ? 0 : g; if (up) { v.gain.setValueAtTime(.0001, t0); v.gain.linearRampToValueAtTime(g, t0 + up); }
      if (dur) { v.gain.setValueAtTime(g, t0 + Math.max(up, d - out)); v.gain.linearRampToValueAtTime(0, t0 + d); }
      s.connect(v); let e = v; if (pan && C.createStereoPanner) { e = C.createStereoPanner(); e.pan.value = pan; v.connect(e); }
      e.connect(into); s.start(t0, from); if (dur) s.stop(t0 + d + .02);
    };
    f.buf ? go() : f.then(go);
  }
  // starts a build so that its peak lands exactly "at" seconds from now
  const land = (n, peak, at, o = {}) => { const lead = at - peak; lead >= 0 ? play(n, { at: lead, ...o }) : play(n, { from: -lead, up: .15, ...o }); };
  const S = f => (...a) => { try { if (on()) f(...a); } catch (e) {} };
  function cut(fade = .09) { if (!C || !scene) return; const s = scene; scene = null; s.gain.setTargetAtTime(0, C.currentTime, fade / 3); setTimeout(() => s.disconnect(), 700); }
  const drum = (i, n) => ["drum1", "drum2", "drum3"][Math.min(2, Math.max(0, 3 - n + i))];

  return {
    cut, warm: S(() => { Promise.all(SMALL.map(load)).then(() => BIG.forEach(load)); }),
    /* around the window */
    tab: S(() => play("slide2", { g: .75 })), lift: S(() => play("slide1", { g: 1.15 })), put: S(() => play("place1", { g: 1.1 })),
    add: S(() => play("place2", { g: 1.2 })), remove: S(() => play("slide3", { g: 1 })), arm: S(() => play("chip", { g: 1.3 })),
    /* the market */
    list: S(() => play("shove")), send: S(() => { play("slide1"); play("swish", { at: .08, g: .8 }); }), buy: S(() => play("till")),
    deal: S(() => { play("slide1", { pan: -.5 }); play("slide3", { at: .14, pan: .5 }); play("coins", { at: .36, g: .8 }); }),
    home: S(() => play("place1")), no: S(() => play("thud", { g: .9 })), spend: S(() => play("purse")),
    /* the pack */
    arrive: S(() => { play("whoosh", { at: .12, g: .8 }); play("thud", { at: .42 }); }),
    rise: S(() => play("takeout", { at: .15, g: .5 })),
    flip: S(() => { play("swish", { g: .8 }); play("place2", { at: .27 }); }),
    reveal: S(tier => {
      if (tier === "gold") { play("gold", { g: .85 }); play("crash", { g: .5 }); play("coins", { at: .45, g: .8 }); }
      else if (tier === "legend") { play("brass", { g: .8 }); play("crash", { g: .8 }); play("crowd", { at: .5, g: .5, dur: 4, up: .5, out: 1.5 }); }
      else if (tier === "mythic") { play("braam"); play("crash2", { g: .8 }); play("sparkle", { at: .3 }); play("victory", { at: .9, g: .6, dur: 4.7, out: 1.4 }); }
      else play(tier);
    }),
    settle: S(() => play("place1", { at: .34, g: .7 })),
    // Gold's clues: a kettle drum each, and an orchestra building into the turn 1.62 seconds after the last
    clue: S((i, n) => { play(drum(i, n)); if (i === n - 1) land("tension", 1.6, 1.62, { g: .9 }); }),
    /* Legend: opening night */
    curtainClose: S(() => { play("curtain", { g: .9 }); play("drum1", { at: .7, g: .8 }); }),
    credit: S((i, n) => { play(drum(i, n)); play("crash", { g: .3 }); }),
    // the roll runs into the fanfare, with strings and a cymbal rising to the same moment
    roll: S(d => { play("drumroll", { from: 4.6 - d, dur: d + .04, up: d * .8, g: 1 }); land("strings", 3.3, d, { g: .8, dur: d + .05 }); land("cymbalrise", 1.95, d, { g: .8 }); }),
    fanfare: S(() => { play("boom", { g: .8 }); play("crash"); play("brass", { g: .8 }); play("crowd", { at: .6, g: .55, dur: 5, up: .8, out: 2 }); }),
    camera: S((pan = 0) => play("camera", { g: .6, pan })),
    /* Mythic: the film that burns. The long build is set off at the start and peaks as the card lands */
    blackout: S(() => { play("powerdown"); }),
    reel: S(() => land("crashrise", 3.1, 4.3, { g: .8 })),
    count: S(i => { play("beeps", { from: [0, 1.19, 2.4][i], dur: .34, g: .9 }); play(["drum1", "drum2", "drum3"][i], { g: .7 }); }),
    burn: S(() => { play("match"); play("fire", { at: .1, dur: 1.1, up: .5 }); land("tension", 1.6, 1.18, { g: .9 }); }),
    mythic: S(() => { play("braam"); play("boom"); play("crash2", { g: .9 }); play("sparkle", { at: .15 }); }),
    letter: S(i => play("hammer", { g: .55, dur: .7, out: .4, pan: -.5 + i * .2 })),
    crown: S(() => { play("victory", { g: .6, dur: 4.7, out: 1.4 }); play("crash", { g: .5 }); }),
  };
}
