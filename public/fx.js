// Fidelio visual effects. Uses GSAP (gsap.com) and Lenis (lenis.darkroom.engineering).
// Several effects are inspired by React Bits (reactbits.dev, MIT + Commons Clause):
// SplitText, BlurText, Grainient, Magnet, ClickSpark, AnimatedList, CountUp, SpotlightCard and PillNav.
// Everything here is decoration only. If a library fails to load, the site works exactly the same.
(() => {
  const gsap = window.gsap;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(pointer: fine)").matches;
  if (!gsap || reduce) return;
  document.documentElement.classList.add("fx");
  if (window.SplitText) gsap.registerPlugin(window.SplitText);
  const $ = id => document.getElementById(id);

  /* Smooth scrolling. Inner scroll areas like the leaderboard keep normal scrolling. */
  if (window.Lenis) {
    try { window.fxLenis = new window.Lenis({ autoRaf: true, prevent: n => !!n.closest?.("[data-lenis-prevent], .ov") }); } catch (e) {}
  }

  /* Soft moving colour background with film grain, like React Bits' Grainient. */
  const bg = document.createElement("div");
  bg.className = "fx-bg";
  bg.setAttribute("aria-hidden", "true");
  bg.innerHTML = `<i class="b1"></i><i class="b2"></i><i class="b3"></i><span class="grain"></span>`;
  document.body.prepend(bg);
  [[".b1", 18, 12], [".b2", -14, 16], [".b3", 12, -10]].forEach(([s, x, y], i) => {
    gsap.to(bg.querySelector(s), { xPercent: x, yPercent: y, scale: 1.15, duration: 14 + i * 4, ease: "sine.inOut", yoyo: true, repeat: -1 });
  });

  /* Logo: letters rise in one after another, then the red full stop drops in. */
  const h1 = document.querySelector(".logo h1");
  if (h1 && window.SplitText) {
    const dot = h1.querySelector("span");
    const word = h1.firstChild;
    const wrap = document.createElement("b");
    wrap.className = "fx-word";
    wrap.textContent = word.textContent;
    h1.replaceChild(wrap, word);
    const split = new window.SplitText(wrap, { type: "chars", aria: "auto" });
    gsap.from(split.chars, { yPercent: 110, opacity: 0, rotate: 6, duration: .9, ease: "expo.out", stagger: .045, delay: .1 });
    if (dot) gsap.from(dot, { y: -60, opacity: 0, duration: .9, ease: "bounce.out", delay: .55 });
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

  /* Play button: drifts towards the pointer, like React Bits' Magnet. */
  const magnet = el => {
    if (!el || !fine) return;
    const xTo = gsap.quickTo(el, "x", { duration: .5, ease: "power3" });
    const yTo = gsap.quickTo(el, "y", { duration: .5, ease: "power3" });
    el.addEventListener("pointermove", e => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - r.left - r.width / 2) * .18);
      yTo((e.clientY - r.top - r.height / 2) * .3);
    });
    el.addEventListener("pointerleave", () => { gsap.to(el, { x: 0, y: 0, duration: .8, ease: "elastic.out(1, .4)" }); });
  };
  magnet($("playBtn"));

  /* Sparks on click, like React Bits' ClickSpark. */
  const cv = document.createElement("canvas");
  cv.className = "fx-sparks";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");
  let sparks = [], running = false;
  const size = () => { const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  size(); addEventListener("resize", size);
  const colour = () => getComputedStyle(document.documentElement).getPropertyValue("--red").trim() || "#b3123a";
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

  /* The last ten seconds: the timer pulses each second. */
  let lastSec = -1;
  new MutationObserver(() => {
    const t = $("timer");
    if (!t.classList.contains("low")) return;
    const s = t.textContent;
    if (s !== lastSec) { lastSec = s; gsap.fromTo(t, { scale: 1.12 }, { scale: 1, duration: .5, ease: "power2.out" }); }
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
