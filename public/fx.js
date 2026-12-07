// Fidelio visual effects. Uses GSAP (gsap.com) and Lenis (lenis.darkroom.engineering).
// Several effects are inspired by React Bits (reactbits.dev, MIT + Commons Clause):
// SplitText, BlurText, ClickSpark, AnimatedList, CountUp, SpotlightCard and PillNav.
// Everything here is decoration only. If a library fails to load, the site works exactly the same.
// The sign's lettering has a thin groove down each stroke, like engraved cinema lettering.
// Each letter carries its own character in data-l so CSS can draw the groove over it.
window.fidGroove = el => {
  if (!el) return;
  const done = el.querySelectorAll(".fx-word > div, .fx-word > span");
  if (done.length) { done.forEach(d => { d.dataset.l = d.textContent; }); return; }
  const t = el.firstChild;
  if (!t || t.nodeType !== 3) return;
  const b = document.createElement("b");
  b.className = "fx-word"; b.setAttribute("aria-label", t.textContent);
  [...t.textContent].forEach(ch => {
    const s = document.createElement("span");
    s.setAttribute("aria-hidden", "true"); s.textContent = ch; s.dataset.l = ch;
    b.appendChild(s);
  });
  el.replaceChild(b, t);
};
window.fidGroove(document.getElementById("miniLogo"));
// Only draw the groove once the lettering's own font has loaded, never over a stand in font.
document.fonts?.load('900 80px "Big Shoulders"').then(() => {
  if (document.fonts.check('900 80px "Big Shoulders"')) document.documentElement.classList.add("groove");
}).catch(() => {});
(() => {
  const gsap = window.gsap;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(pointer: fine)").matches;
  let calm = false;
  try { calm = !!(JSON.parse(localStorage.getItem("fid_settings") || "{}").calm); } catch (e) {}
  if (!gsap || reduce || calm || !window.SplitText) { window.fidGroove(document.querySelector(".logo h1")); if (!gsap || reduce || calm) return; }
  document.documentElement.classList.add("fx");
  if (window.SplitText) gsap.registerPlugin(window.SplitText);
  const $ = id => document.getElementById(id);

  /* Smooth scrolling. Inner scroll areas like the leaderboard keep normal scrolling. */
  if (window.Lenis) {
    try { window.fxLenis = new window.Lenis({ autoRaf: true, prevent: n => !!n.closest?.("[data-lenis-prevent], .ov") }); } catch (e) {}
  }

  /* The neon sign: the letters flicker on like an old cinema sign warming up,
     and every so often one letter stutters. */
  const h1 = document.querySelector(".logo h1");
  let chars = [];
  if (h1 && window.SplitText) {
    const word = h1.firstChild;
    const wrap = document.createElement("b");
    wrap.className = "fx-word";
    wrap.textContent = word.textContent;
    h1.replaceChild(wrap, word);
    chars = new window.SplitText(wrap, { type: "chars", aria: "auto" }).chars;
    window.fidGroove(h1);
    const dot = h1.querySelector("span");
    if (dot) chars.push(dot);
    const zap = big => document.dispatchEvent(new CustomEvent("fid:flicker", { detail: { big } }));
    setTimeout(() => zap(true), 250);
    chars.forEach((c, i) => {
      gsap.timeline({ delay: .25 + Math.random() * .5 })
        .set(c, { opacity: .08 })
        .to(c, { opacity: 1, duration: .04 }).to(c, { opacity: .15, duration: .06, delay: .05 + Math.random() * .1 })
        .to(c, { opacity: 1, duration: .04 }).to(c, { opacity: .3, duration: .05, delay: Math.random() * .2 })
        .to(c, { opacity: 1, duration: .05 });
    });
    const stutter = () => {
      const c = chars[Math.floor(Math.random() * chars.length)];
      zap(false);
      gsap.timeline().to(c, { opacity: .25, duration: .05 }).to(c, { opacity: 1, duration: .05 }).to(c, { opacity: .4, duration: .04, delay: .06 }).to(c, { opacity: 1, duration: .06 });
      setTimeout(stutter, 6000 + Math.random() * 9000);
    };
    setTimeout(stutter, 5000);
  }

  /* Marquee bulbs around the sign, chasing round like an old picture palace. */
  const mq = document.querySelector(".marquee");
  if (mq) {
    let bulbs = [];
    const place = () => {
      bulbs.forEach(b => b.remove());
      const w = mq.clientWidth, h = mq.clientHeight, gap = 22, inset = 11;
      const pts = [];
      const W = w - inset * 2, H = h - inset * 2, per = 2 * (W + H), n = Math.max(12, Math.round(per / gap));
      for (let i = 0; i < n; i++) {
        let d = (i / n) * per, x, y;
        if (d < W) { x = inset + d; y = inset; }
        else if ((d -= W) < H) { x = w - inset; y = inset + d; }
        else if ((d -= H) < W) { x = w - inset - d; y = h - inset; }
        else { d -= W; x = inset; y = h - inset - d; }
        pts.push([x, y]);
      }
      bulbs = pts.map(([x, y]) => { const b = document.createElement("i"); b.className = "bulb"; b.style.left = x + "px"; b.style.top = y + "px"; mq.appendChild(b); return b; });
      gsap.killTweensOf(".marquee .bulb");
      gsap.set(bulbs, { opacity: .45 });
      gsap.to(bulbs, { opacity: 1, duration: 1, ease: "sine.inOut", stagger: { each: .18, repeat: -1, yoyo: true } });
    };
    place();
    let rt = 0;
    addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(place, 150); });
    document.fonts?.ready?.then(place);
  }
  /* Tagline: words come into focus, like React Bits' BlurText. */
  const tag = document.querySelector(".logo p");
  if (tag && window.SplitText) {
    const s = new window.SplitText(tag, { type: "words", aria: "auto" });
    gsap.from(s.words, { filter: "blur(10px)", opacity: 0, y: 8, duration: .7, ease: "power3.out", stagger: .05, delay: .45 });
  }
  gsap.from(["#times", "#playBtn", ".lb"], { y: 24, opacity: 0, duration: .8, ease: "power3.out", stagger: .1, delay: .6, clearProps: "transform,opacity" });

  /* Time pills: a dark pill slides to whichever time is chosen. */
  const times = $("times");
  const ind = document.createElement("span");
  ind.className = "fx-ind";
  times.prepend(ind);
  let first = true;
  const moveInd = () => {
    const b = times.querySelector('[aria-pressed="true"]');
    if (!b) return;
    if (ind.parentNode !== times) times.prepend(ind);
    const to = { x: b.offsetLeft, y: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight };
    first ? gsap.set(ind, to) : gsap.to(ind, { ...to, duration: .45, ease: "back.out(1.6)" });
    first = false;
  };
  new MutationObserver(moveInd).observe(times, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  addEventListener("resize", () => { first = true; moveInd(); });
  requestAnimationFrame(moveInd);

  /* Sparks on click, like React Bits' ClickSpark. */
  const cv = document.createElement("canvas");
  cv.className = "fx-sparks";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");
  let sparks = [], running = false;
  const size = () => { const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  size(); addEventListener("resize", size);
  const colour = () => getComputedStyle(document.documentElement).getPropertyValue("--bulb").trim() || "#ffd98a";
  const burst = (x, y, n = 10, len = 18, col = colour()) => {
    const t = performance.now();
    for (let i = 0; i < n; i++) sparks.push({ x, y, a: (Math.PI * 2 * i) / n + Math.random() * .3, t, len, col });
    if (!running) { running = true; requestAnimationFrame(draw); }
  };
  const draw = now => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    sparks = sparks.filter(s => {
      const p = (now - s.t) / 450;
      if (p >= 1) return false;
      const e = 1 - Math.pow(1 - p, 3), d = e * 34, l = s.len * (1 - e);
      ctx.strokeStyle = s.col; ctx.globalAlpha = 1 - p; ctx.lineWidth = 2.2; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(s.x + d * Math.cos(s.a), s.y + d * Math.sin(s.a));
      ctx.lineTo(s.x + (d + l) * Math.cos(s.a), s.y + (d + l) * Math.sin(s.a));
      ctx.stroke();
      return true;
    });
    ctx.globalAlpha = 1;
    if (sparks.length) requestAnimationFrame(draw); else running = false;
  };
  document.addEventListener("click", e => {
    const b = e.target.closest(".play, .btn.primary, .times button");
    if (b && e.clientX) burst(e.clientX, e.clientY, 9, 14);
  });

  /* Glow that follows the pointer across cards, like React Bits' SpotlightCard. */
  if (fine) document.addEventListener("pointermove", e => {
    const c = e.target.closest?.(".lb, .card, .modal");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", `${e.clientX - r.left}px`);
    c.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, { passive: true });

  /* Leaderboard rows slide in one after another, like React Bits' AnimatedList. */
  document.addEventListener("fid:board", () => {
    const rows = [...document.querySelectorAll("#list .row")].slice(0, 12);
    gsap.fromTo(rows, { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: .45, ease: "power2.out", stagger: .035, clearProps: "transform,opacity" });
  });

  /* Moving between the home page, the game and the results. */
  document.addEventListener("fid:view", e => {
    const el = $(e.detail);
    if (el) gsap.fromTo(el, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out", clearProps: "transform,opacity" });
    if (e.detail === "game") gsap.fromTo("#timer", { scale: .7, opacity: 0 }, { scale: 1, opacity: 1, duration: .6, ease: "back.out(2)" });
  });

  /* A correct answer: the counter pops and sparks, the new film springs in. */
  document.addEventListener("fid:correct", () => {
    const cnt = $("cnt"), chip = $("chips").firstElementChild;
    gsap.fromTo(cnt, { scale: 1.45, color: colour() }, { scale: 1, color: "", duration: .5, ease: "back.out(3)", clearProps: "color" });
    const r = cnt.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 12, 16);
    if (chip) gsap.fromTo(chip, { scale: .4, opacity: 0, y: 10 }, { scale: 1, opacity: 1, y: 0, duration: .5, ease: "back.out(2.4)" });
    gsap.fromTo("#fb", { y: 6, opacity: 0 }, { y: 0, opacity: 1, duration: .3, ease: "power2.out" });
  });

  /* When time is running low the timer pulses with the heartbeat sound. */
  let lastSec = -1;
  new MutationObserver(() => {
    const t = $("timer");
    if (!t.classList.contains("low")) return;
    const s = t.textContent;
    if (s !== lastSec) {
      lastSec = s;
      const beat = () => gsap.fromTo(t, { scale: 1.12 }, { scale: 1, duration: .45, ease: "power2.out" });
      beat();
      // the heartbeat doubles up in the last five seconds, so the timer does too
      const n = parseInt(String(s).split(":").pop(), 10);
      if (String(s).startsWith("0:") && n <= 5) setTimeout(() => { if (t.textContent === s) beat(); }, 500);
    }
  }).observe($("timer"), { childList: true, characterData: true, subtree: true });

  /* Results: the score counts up, like React Bits' CountUp, then the films fall into place. */
  document.addEventListener("fid:end", e => {
    const el = $("endScore"), n = Number(e.detail) || 0, o = { v: 0 };
    gsap.to(o, { v: n, duration: Math.min(2, .6 + n * .03), ease: "power3.out", onUpdate: () => { el.textContent = Math.round(o.v); } });
    gsap.from("#endChips .chip", { opacity: 0, y: 12, scale: .8, duration: .4, ease: "back.out(2)", stagger: { each: .025, from: "start" }, delay: .3 });
    gsap.from(".acts .btn, #endCta, #breakCard:not(.hide)", { opacity: 0, y: 14, duration: .5, ease: "power3.out", stagger: .06, delay: .15, clearProps: "transform,opacity" });
  });

  /* Windows like sign in, friends and profiles scale gently into view. */
  document.querySelectorAll(".ov").forEach(o => {
    new MutationObserver(() => {
      if (o.classList.contains("hide")) return;
      gsap.fromTo(o, { opacity: 0 }, { opacity: 1, duration: .25, ease: "power1.out" });
      gsap.fromTo(o.firstElementChild, { scale: .94, y: 16, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: .45, ease: "back.out(1.6)", clearProps: "transform,opacity" });
    }).observe(o, { attributes: true, attributeFilter: ["class"] });
  });
})();
