// Film packs, the card collection and the player market.
// The server picks every film and keeps every coin. This only puts on the show.
import { makePackSound } from "./packsound.js";
import { initExtras } from "./cardextras.js";

export function initPacks({ $, esc, rpc, S, sfx, toast, closeAll, confetti, audio, tone, noise, openFilm, openProfile, configured, isNetErr, getMe, duck }) {
  let packs = null, packSeq = 0, tab = "packs", tier = null, query = "", by = "type", kind = "red", shown = 0, art3d = null, idle = null;
  const dup = { on: false }, pickd = { on: false, m: new Map() }, mk = { view: "browse", q: "", tier: "", sort: "new", film: null, filmName: "" };
  const TIERS = [["mythic", "Mythic"], ["legend", "Legend"], ["gold", "Gold"], ["silver", "Silver"], ["bronze", "Bronze"]], TIER_NAME = Object.fromEntries(TIERS);
  const coinIco = `<svg class="coin" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#e9b949" stroke="#8a5d17" stroke-width="1.5"/><circle cx="12" cy="12" r="7" fill="none" stroke="#a87423" stroke-width="1.2"/><path d="M10 8.5v7l5.5-3.5z" fill="#7a4e12"/></svg>`;
  const num = n => Number(n).toLocaleString();
  const nCoins = n => `${num(n)} coin${n === 1 ? "" : "s"}`;
  const TM = "https://image.tmdb.org/t/p/";
  const nth = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  // a shiny copy is kept as a minus number: -1 is a shiny First Owner
  const ownTxt = o => { const n = Math.abs(o), t = n === 1 ? "First Owner" : n > 100 ? "100+ Owner" : `${nth(n)} Owner`; return o < 0 ? `Shiny ${t}` : t; }, ownCls = n => `own${Math.min(Math.abs(n), 4)}`;
  const isSh = c => c.sh !== undefined ? c.sh : c.owner ? c.owner < 0 : !!(c.owners && c.owners[0] < 0), byOwn = (a, b) => (b < 0) - (a < 0) || Math.abs(a) - Math.abs(b);
  const SHINE = 5, shCls = c => isSh(c) ? " shiny" : "", tierTxt = (t, sh) => `${sh ? "Shiny " : ""}${TIER_NAME[t]}`;
  const face = (c, big) => `<span class="fcin">${c.poster ? `<img src="${TM}${big ? "w500" : "w185"}${esc(c.poster)}" alt="" ${big ? "" : `loading="lazy"`}>` : ""}${isSh(c) ? `<i class="foil"></i>` : ""}${c.rating > 0 ? `<span class="fcr">${Math.round(c.rating * 10)}</span>` : ""}${c.copies > 1 ? `<span class="fcx">×${c.copies}</span>` : ""}
    <span class="fct">${isSh(c) ? `<em class="shtag">Shiny</em>` : ""}<b>${esc(c.title)}</b><small>${c.year || ""}</small>${c.owner && !big ? `<small class="ownt ${ownCls(c.owner)}">${ownTxt(c.owner)}</small>` : ""}</span></span>`;
  const label = c => `${esc(c.title)}${c.year ? `, ${c.year}` : ""}, ${tierTxt(c.tier, isSh(c))} card${c.owner ? `, ${ownTxt(c.owner)}` : ""}`;
  const cardHtml = (c, at = "") => `<button type="button" class="fcard t-${c.tier}${shCls(c)}" ${at || `data-card="${c.id}"`} aria-label="${label(c)}">${face(c)}</button>`;
  const thumb = c => `<span class="fcard mini t-${c.tier}${shCls(c)}" role="img" aria-label="${label(c)}">${face(c)}</span>`;
  const packX = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>`;
  const calm = () => S.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cards = new Map(); // cards on screen, by film

  /* ---------- the button on the homepage ---------- */
  async function loadPacks() {
    const seq = ++packSeq;
    if (configured && getMe()) { try { const d = await rpc("packs_info"); if (seq !== packSeq) return; packs = d; packs.freeAt = Date.now() + d.next_free * 1000; if (packs.theme) packs.themeEnd = Date.now() + packs.theme.until * 1000; } catch (e) { if (!packs) return; } } else packs = null;
    renderPacksBtn();
  }
  function renderPacksBtn() {
    const b = $("packsBtn"); if (!configured) return;
    // coins in the top bar, shortened once they'd take up too much room
    const h = $("coinBtn");
    if (h && packs) { const n = packs.coins; h.innerHTML = `${coinIco}<b>${n < 100000 ? num(n) : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)}</b>`; h.title = nCoins(n); h.setAttribute("aria-label", `${nCoins(n)}. Open film packs`); h.classList.remove("hide"); }
    const free = !packs || packs.free, news = packs && packs.news, offers = packs && packs.offers;
    $("packsTxt").innerHTML = `Film packs<small>${offers ? `${offers} offer update${offers === 1 ? "" : "s"}` : news ? `${news} market update${news === 1 ? "" : "s"}` : free ? "Free pack ready" : nCoins(packs.coins)}</small>${news ? `<i class="pbadge" aria-hidden="true">${news > 99 ? "99+" : news}</i>` : ""}`;
    b.classList.toggle("ready", !!(packs && (packs.free || news))); b.classList.remove("hide");
  }
  const gotCoins = n => { if (packs) packs.coins = n; renderPacksBtn(); };
  const canBuy = n => !packs || n >= packs.price;
  // what each pack is called, its promise, and the colours of the bits that fly off
  const KINDS = { red: ["Film pack", "One film card", ["#c3122b", "#e9b95a", "#8d0f20"]], green: ["Premium pack", "Increased odds", ["#0a9a58", "#f0c868", "#04502f"]], blue: ["Royal pack", "Silver or better, every time", ["#2349d6", "#f0c868", "#10226f"]], gold: ["Gold pack", "Gold or better, every time", ["#f7cf62", "#d49a2a", "#fff0bd"]] };
  // The themed pack changes every week, so its name comes from the server
  const THEME = { christmas: "#e2574c", halloween: "#ff8a2b", valentine: "#ff7fa8", oscars: "#f2cd6b", scifi: "#4fd3e0", animation: "#ff9f4a", eighties: "#ff5fc4", crime: "#d8a878", marvel: "#ff5a4f", comedy: "#ffd23f", world: "#5cc7a2", nineties: "#a78bff", western: "#e0964f", dc: "#6fa8ff", fantasy: "#a4d66a", noir: "#c9ced8", billion: "#7fd88a", mystery: "#b98cff" };
  const K = k => k === "theme" ? [packs.theme.name, packs.theme.blurb, [THEME[packs.theme.key] || "#e9b95a", "#f0c868", "#2a1a10"]] : KINDS[k], wearing = k => k === "theme" ? `theme:${packs.theme.key}` : k;
  const endsIn = () => { const h = Math.max(0, (packs.themeEnd - Date.now()) / 36e5), d = Math.ceil(h / 24); return h > 24 ? `Ends in ${d} days` : h >= 1 ? `Ends in ${Math.floor(h)} hour${h < 2 ? "" : "s"}` : "Ends soon"; };
  const sel = () => kind === "theme" && packs.theme || packs.packs.find(p => p.id === kind) || packs.packs[0];
  const checkFree = () => { if (packs && !packs.free && Date.now() > packs.freeAt) loadPacks(); };

  /* ---------- the window ---------- */
  const packWait = () => { const m = Math.max(1, Math.ceil((packs.freeAt - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
  const packBtns = again => {
    const p = sel(), short = p.price - packs.coins, free = packs.free && (kind === "red" || again);
    return (free ? `<button class="btn primary" data-open="free">Open free pack</button>` : "")
      + (short <= 0 ? `<button class="btn ${free ? "" : "primary"}" data-open="buy">${again ? "Open 1" : "Buy this pack"} · ${coinIco}${num(p.price)}</button><button class="btn" data-open="ten" ${packs.coins < p.price * 10 ? "disabled" : ""}>Open 10${again ? "" : " packs"} · ${coinIco}${num(p.price * 10)}</button>`
        : free ? "" : `<p class="note pshort">${num(short)} more coin${short === 1 ? "" : "s"} for ${again ? "another" : "this pack"}.${packs.free ? "" : ` Your next free one is in ${packWait()}.`}</p>`);
  };
  const oddsHtml = () => { const o = sel().odds; return TIERS.filter(([k]) => o[k] > 0).map(([k, n]) => `<li class="t-${k}"><i></i>${n}<span>${o[k] < 1 ? `1 in ${num(Math.round(100 / o[k]))}` : `${o[k]}% chance`}</span></li>`).join("") + (o.shiny ? `<li class="oshiny"><i></i>Any card being shiny<span>${o.shiny}% chance</span></li>` : ""); };
  const pickHtml = () => `<div class="ppick" role="group" aria-label="Choose a pack">${packs.packs.map(p => `<button type="button" class="k-${p.id}" data-kind="${p.id}" aria-pressed="${p.id === kind}"><img alt="" data-thumb="${p.id}"><b>${KINDS[p.id][0].replace(" pack", "")}</b><span>${p.id === "red" && packs.free ? "Free" : `${coinIco}${p.price}`}</span></button>`).join("")}${packs.theme ? `<button type="button" class="ptheme" style="--k:${THEME[packs.theme.key] || "#e9b95a"}" data-kind="theme" aria-pressed="${kind === "theme"}"><img alt="" data-thumb="theme"><span><b>${esc(packs.theme.name)}</b><small>${esc(packs.theme.blurb)}. ${endsIn()}</small></span><span>${coinIco}${packs.theme.price}</span></button>` : ""}</div>`;
  async function paintThumbs() { try { art3d = art3d || await import("./pack3d.js"); for (const p of packs.theme ? [...packs.packs, packs.theme] : packs.packs) { const u = await art3d.packThumb(wearing(p.id)); document.querySelectorAll(`[data-thumb="${p.id}"]`).forEach(i => { i.src = u; }); } } catch (e) {} }
  // Choosing a pack: the big one spins round and comes back in its new colours
  function choose(k) {
    if (k === kind) return; kind = k; snd.lift();
    $("packBox").querySelectorAll("[data-kind]").forEach(b => b.setAttribute("aria-pressed", b.dataset.kind === k));
    $("packName").textContent = K(k)[0]; $("packSays").textContent = K(k)[1]; $("packActs").innerHTML = packBtns(false); $("packOdds").innerHTML = oddsHtml();
    const p = idle, g = window.gsap; if (!p) { startIdle(); return; }
    if (!g || calm()) { p.wear(wearing(k)); return; }
    g.killTweensOf(p.s); g.to(p.s, { ry: Math.PI / 2, duration: .16, ease: "power2.in", onComplete: async () => { await p.wear(wearing(k)); if (idle !== p) return; g.fromTo(p.s, { ry: -Math.PI / 2 }, { ry: 0, duration: .5, ease: "back.out(1.5)" }); } });
  }
  const head = () => `${packX}<h2>Film packs</h2><p class="pcoins">${coinIco}<b>${num(packs.coins)}</b> coin${packs.coins === 1 ? "" : "s"}</p>
    <div class="pseg" role="group" aria-label="Film packs">${[["packs", "Packs"], ["cards", "Collection"], ["market", "Market"], ["offers", "Offers"]].map(([k, n]) => { const d = k === "offers" ? packs.offers : k === "market" ? packs.news - packs.offers : 0; return `<button type="button" data-tab="${k}" aria-pressed="${tab === k || (k === "cards" && tab === "sets")}">${n}${d ? `<i class="pdot">${d}</i>` : ""}</button>`; }).join("")}</div>`;
  const stopIdle = () => { if (idle) { idle.stop(); idle = null; } };
  // A slowly turning pack that leans towards the pointer
  async function startIdle() {
    stopIdle();
    const cv = $("packCv"); if (!cv) return;
    try {
      art3d = art3d || await import("./pack3d.js");
      if (!cv.isConnected) return;
      const p = await art3d.makePack(cv, getMe() ? wearing(kind) : "red");
      if (p && !cv.isConnected) { p.stop(); return; }
      if (p) { idle = p; p.s.height = 236; if (calm()) p.s.float = 0; cv.parentNode.classList.add("on"); return; }
    } catch (e) {}
    flatPack(cv);
  }
  async function flatPack(cv) {
    try { const a = await art3d.packArt(getMe() ? wearing(kind) : "red"), c = document.createElement("canvas"); c.width = 512; c.height = 788; c.getContext("2d").drawImage(a.colour, 0, 0, 512, 788); c.className = "pflat"; cv.replaceWith(c); } catch (e) {}
  }
  function render() {
    const box = $("packBox"); stopIdle(); cards.clear();
    if (!getMe()) {
      box.innerHTML = `${packX}<h2>Film packs</h2><div class="pstage"><canvas id="packCv" aria-hidden="true"></canvas></div><p class="pintro">Every pack has a film card inside. You get a free one every day, and you can earn coins for more by playing. Then sell and trade cards with other players.</p><button class="btn primary daygo" data-su>Create an account to open one</button>`;
      startIdle(); return;
    }
    if (kind === "theme" && !packs.theme) kind = "red";
    if (tab === "packs") {
      box.innerHTML = `${head()}<div class="pstage"><canvas id="packCv" aria-hidden="true"></canvas></div><div class="psay" aria-live="polite"><b id="packName">${esc(K(kind)[0])}</b><span id="packSays">${esc(K(kind)[1])}</span></div>${pickHtml()}<div class="pacts" id="packActs">${packBtns(false)}</div>
        <p class="note pearn">You earn 1 coin for every film you name in a normal round or the daily challenge. Games with friends don't earn coins.</p>
        <details class="podds"><summary>What are my chances?</summary><p>Every pack has one film, from every film in the game. The higher it's rated and the better known it is, the rarer the card. Films hardly anyone has rated are always Bronze. The four Mythics are hand picked and almost impossible to find. Extra copies go in your duplicates, to sell or trade. Any card can also be shiny, which looks different and quick sells for ${SHINE} times as much.</p>
          <ul id="packOdds">${oddsHtml()}</ul></details>`;
      startIdle(); paintThumbs();
    } else if (tab === "cards") renderCards(); else if (tab === "sets") ex.renderSets(); else if (tab === "offers") renderOffers(); else if (mk.view === "auctions") ex.renderAuctions(); else if (mk.view === "mine") renderMine(); else renderMarket();
  }
  const search = (id, v, ph) => `<input type="search" class="psearch" id="${id}" value="${esc(v)}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" spellcheck="false">`;
  let wait = 0; const later = f => { clearTimeout(wait); wait = setTimeout(f, 260); };

  /* ---------- collection ---------- */
  function renderCards() {
    const own = packs.owned, tot = packs.totals || {}, sum = o => Object.values(o).reduce((a, b) => a + b, 0), have = sum(own);
    $("packBox").innerHTML = `${head()}<h3 class="dayh">Your collection <small>${num(have)} of ${num(sum(tot))}</small></h3>
      ${pickd.on || !packs.showcase ? "" : `<div class="cmore"><button type="button" data-goto="sets"><b>Film sets</b><small>Complete them for coins</small></button><button type="button" data-goto="exchange"><b>Exchange</b><small>10 cards for a better one</small></button></div>`}
      ${have ? `<div class="ptabs" role="group" aria-label="Show cards">${[[null, "All"], ...TIERS].map(([k, n]) => `<button type="button" data-tier="${k || ""}" aria-pressed="${tier === k}" class="${k ? `t-${k}` : ""}">${n} <small>${k ? `${own[k] || 0}/${num(tot[k] || 0)}` : have}</small></button>`).join("")}</div>
      <div class="ptabs msub" role="group" aria-label="Collection or duplicates"><button type="button" data-dups="" aria-pressed="${!dup.on}">Collection</button><button type="button" data-dups="1" aria-pressed="${dup.on}">Duplicates <small>${num(packs.dups)}</small></button>${dup.on && !packs.dups ? "" : `<button type="button" class="pselb" id="pickOn" aria-pressed="${pickd.on}">${pickd.on ? "Cancel" : "Select"}</button>`}</div>
      ${dup.on ? `<p class="note pdup">Extra copies wait here. Sell, trade or quick sell them, or swap one into your collection.</p>${packs.bulk.n ? `<button type="button" class="btn pbulk" id="dupAll">Quick sell ${packs.bulk.n === 1 ? "1 duplicate" : `all ${num(packs.bulk.n)}`} for ${coinIco}${num(packs.bulk.coins)}</button>${packs.dups > packs.bulk.n ? `<p class="note pdup">Legends, Mythics and shiny cards aren't included. Sell those one at a time.</p>` : ""}` : ""}` : `<div class="mrow msel"><select id="packBy" aria-label="Sort by">${[["type", "Sort by card type"], ["franchise", "Sort by franchise"], ["director", "Sort by director"]].map(([k, n]) => `<option value="${k}" ${k === by ? "selected" : ""}>${n}</option>`).join("")}</select></div>`}
      ${have > 12 ? search("packQ", query, "Search your cards") : ""}<div class="pgrid" id="packGrid"></div><button class="btn dmore hide" id="packMore">Show more</button>
      <label class="chk pshow1"><input type="checkbox" id="packHide" ${packs.hidden ? "" : "checked"}> <span>Let other players see my collection<br><small>They can look at your cards on your profile and make you offers.</small></span></label>${pickd.on ? `<div class="mfoot pickfoot"><p id="pickTxt" aria-live="polite"></p><div class="mrow"><button type="button" class="btn" id="pickAll">Select all</button><button type="button" class="btn primary" id="pickSell"></button></div></div>` : ""}` : `<p class="note">Nothing here yet. Open your first pack to start it, or buy a card from the market.</p>`}`;
    const q = $("packQ"); if (q) q.oninput = () => later(() => { query = q.value.trim(); loadCards(0); });
    if ($("packBy")) $("packBy").onchange = e => { snd.tab(); by = e.target.value; loadCards(0); };
    if ($("packHide")) $("packHide").onchange = async e => { const h = !e.target.checked; try { await rpc("hide_my_cards", { p_hide: h }); packs.hidden = h; snd.tab(); toast(h ? "Your collection is private now." : "Other players can see your collection."); } catch (x) { e.target.checked = h; toast(x.message); } };
    if ($("dupAll")) { const v = packs.bulk; twice($("dupAll"), `Tap again to sell ${v.n === 1 ? "it" : `all ${num(v.n)}`} for ${coinIco}${num(v.coins)}`, async () => { const r = await rpc("quick_sell_all", { p_expect: v.coins }); snd.buy(); toast(`Sold for ${nCoins(r.got)}.`); await loadPacks(); render(); }); }
    if ($("pickOn")) $("pickOn").onclick = () => { snd.tab(); pickd.on = !pickd.on; pickd.m.clear(); const y = $("packBox").scrollTop; render(); $("packBox").scrollTop = y; };
    if (pickd.on) { $("pickAll").onclick = pickShown; drawPicks(); }
    if (have) loadCards(0);
  }
  // Picking several cards to quick sell. In the collection each one is a single card, in the duplicates it's every spare copy.
  const PMAX = 500, spareOf = c => dup.on ? (c.owners ? c.owners.length : c.copies) - 1 : 1;
  const worthOf = c => (dup.on ? c.owners.slice(1) : [isSh(c) ? -1 : 1]).reduce((a, o) => a + packs.values[c.tier] * (o < 0 ? SHINE : 1), 0);
  const pickSum = () => [...pickd.m.values()].reduce((a, x) => ({ n: a.n + x.n, v: a.v + worthOf(x.c) }), { n: 0, v: 0 });
  function drawPicks() {
    if (!pickd.on || !$("pickSell")) return; const t = pickSum(), b = $("pickSell").cloneNode(); $("pickSell").replaceWith(b); // a fresh button, so a half finished "tap again" is forgotten
    $("packGrid").classList.add("picking"); $("packGrid").querySelectorAll("[data-card]").forEach(e => { const on = pickd.m.has(+e.dataset.card); e.classList.toggle("on", on); e.setAttribute("aria-pressed", on); });
    const by = TIERS.map(([k, n]) => [[...pickd.m.values()].filter(x => x.c.tier === k).reduce((a, x) => a + x.n, 0), n]).filter(x => x[0]).map(([c, n]) => `${num(c)} ${n}`).join(", ");
    $("pickTxt").innerHTML = t.n ? `<b>${num(t.n)} card${t.n === 1 ? "" : "s"}</b> <small>${by}</small>` : `Tap the cards you want to quick sell.<small>${TIERS.map(([k, n]) => `<span>${n} ${coinIco}${num(packs.values[k])}</span>`).join("")}</small>`;
    const say = `Sell for ${coinIco}${num(t.v)}`; b.innerHTML = t.n ? say : "Quick sell"; b.disabled = !t.n;
    twice(b, `Tap again to sell ${num(t.n)}`, async () => {
      const films = [], owners = []; pickd.m.forEach(x => { (dup.on ? x.c.owners.slice(1) : [0]).forEach(o => { films.push(x.c.id); owners.push(o); }); });
      const r = await rpc("quick_sell_cards", { p_films: films, p_owners: owners, p_kept: !dup.on }); snd.buy(); toast(`Sold ${num(r.n)} card${r.n === 1 ? "" : "s"} for ${nCoins(r.got)}.`); pickd.on = false; pickd.m.clear(); await loadPacks(); render(); $("packBox").scrollTop = 0;
    });
  }
  function togglePick(c) { if (pickd.m.has(c.id)) { pickd.m.delete(c.id); snd.remove(); } else { const n = spareOf(c); if (pickSum().n + n > PMAX) { toast(`You can sell up to ${PMAX} cards at once.`); return; } pickd.m.set(c.id, { c, n }); snd.add(Math.min(9, pickd.m.size - 1)); } drawPicks(); }
  // Everything on screen apart from Legends, Mythics and shiny cards, which have to be picked by hand
  function pickShown() { let left = PMAX - pickSum().n, rare = 0; $("packGrid").querySelectorAll("[data-card]").forEach(e => { const c = cards.get(+e.dataset.card); if (!e.offsetParent || !c || pickd.m.has(c.id)) return; if (c.tier === "legend" || c.tier === "mythic" || (dup.on ? c.owners.slice(1).some(o => o < 0) : isSh(c))) { rare++; return; } const n = spareOf(c); if (n > left) return; left -= n; pickd.m.set(c.id, { c, n }); }); snd.add(3); if (rare) toast("Legends, Mythics and shiny cards are left out. Tap them yourself if you're sure."); drawPicks(); }
  // Cards under a heading for each franchise or director, with how many of theirs you've got
  const FEW = 6;
  async function loadGroups(from) {
    const t = tier, qq = query, b = by, grid = $("packGrid"); if (!grid) return;
    let list; try { list = await rpc("my_card_groups", { p_by: b, p_tier: t, p_q: qq || null, p_offset: from, p_limit: 20 }); } catch (e) { toast(e.message); return; }
    if (t !== tier || qq !== query || b !== by || grid !== $("packGrid")) return;
    if (!from) grid.innerHTML = ""; grid.classList.add("groups");
    grid.insertAdjacentHTML("beforeend", list.map(g => {
      g.cards.forEach(c => cards.set(c.id, c));
      const full = g.name && g.have === g.total && g.total > 1;
      return `<section class="cgroup${full ? " full" : ""}"><h4>${g.name ? esc(g.name) : b === "franchise" ? "Not in a franchise" : "Other"} <small>${g.name ? (full ? `All ${g.total}` : `${g.have} of ${num(g.total)}`) : num(g.have)}</small></h4>${g.name ? `<i class="cbar"><i style="width:${g.have / g.total * 100}%"></i></i>` : ""}
        <div class="pgrid">${g.cards.map((c, i) => cardHtml({ ...c, copies: 0 }).replace('class="fcard', `class="${i >= FEW && g.cards.length > FEW ? "extra " : ""}fcard`)).join("")}</div>${g.cards.length > FEW ? `<button type="button" class="link" data-all>Show all ${num(g.cards.length)}</button>` : ""}</section>`;
    }).join("")); drawPicks();
    if (!from && !list.length) grid.innerHTML = `<p class="note">${qq ? "No cards match that." : `No ${TIER_NAME[t] || ""} cards yet.`}</p>`;
    const more = $("packMore"); more.classList.toggle("hide", list.length < 20); more.onclick = () => loadGroups(from + 20);
  }
  async function loadCards(from) {
    if (by !== "type" && !dup.on) return loadGroups(from);
    const t = tier, qq = query, dd = dup.on, grid = $("packGrid"); if (!grid) return;
    let list; try { list = await rpc("my_cards", { p_tier: t, p_offset: from, p_limit: 60, p_q: qq || null, p_dups: dd }); } catch (e) { return; }
    if (t !== tier || qq !== query || dd !== dup.on || (by !== "type" && !dd) || grid !== $("packGrid")) return;
    if (!from) { grid.innerHTML = ""; grid.classList.remove("groups"); }
    list.forEach(c => cards.set(c.id, c));
    grid.insertAdjacentHTML("beforeend", list.map(c => cardHtml({ ...c, copies: dd && c.copies > 2 ? c.copies - 1 : 0, sh: dd ? (c.owners || []).slice(1).some(o => o < 0) : isSh(c) })).join("")); drawPicks();
    if (!from && !list.length) grid.innerHTML = `<p class="note">${dd && !qq ? "No duplicates here." : qq ? "No cards match that." : `No ${TIER_NAME[t] || ""} cards yet.`}</p>`;
    const more = $("packMore"); more.classList.toggle("hide", list.length < 60); more.onclick = () => loadCards(from + 60);
  }
  const back = (to, txt) => `<button type="button" class="link pback" data-back="${to}">‹ ${txt}</button>`;
  // Your own card can be turned over. The back is drawn the first time it's needed.
  const flipCard = c => `<div class="pstage done t-${c.tier}"><i class="prays"></i><div class="cflip"><div class="cturn" id="cTurn"><div class="cside"><button type="button" class="fcard big t-${c.tier}${shCls(c)}" data-film="${c.id}" aria-label="About ${esc(c.title)}">${face({ ...c, copies: 0 }, true)}</button></div><div class="cside cback" inert><button type="button" class="fcard big t-${c.tier}" id="cBack" aria-label="Turn the card back over"><span class="fcin"></span><span class="cown" id="cOwn"></span></button></div></div></div></div><div class="cflipb"><button type="button" class="btn" id="cFlip" aria-pressed="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-4.5L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.5L4 15M4 20v-5h5"/></svg>Flip card</button></div>`;
  const setOwn = n => { const e = $("cOwn"); if (e) { e.textContent = n ? ownTxt(Math.abs(n)) : ""; e.className = `cown ${n ? ownCls(n) : ""}`; }
    // the front follows the copy that's picked, so a shiny one looks shiny
    const f = $("cTurn") && $("cTurn").querySelector(".fcard"), t = $("packBox").querySelector(".pres .ptier"), sh = n < 0; if (!f || !n) return;
    if (f.classList.contains("shiny") !== sh) { f.classList.toggle("shiny", sh); if (sh) { f.querySelector(".fcin").insertAdjacentHTML("beforeend", `<i class="foil"></i>`); f.querySelector(".fct").insertAdjacentHTML("afterbegin", `<em class="shtag">Shiny</em>`); } else f.querySelectorAll(".foil, .shtag").forEach(x => x.remove()); }
    if (t) t.textContent = t.textContent.replace(/^Shiny /, "").replace(/^/, sh ? "Shiny " : ""); };
  function flips(c) {
    setOwn(c.owner);
    const turn = $("cTurn"), [front, rear] = turn.children, b = $("cFlip");
    // the picture is fully ready before the first turn, so it can't pop in late
    const art = import("./pack3d.js").then(m => (art3d = art3d || m, m.rarityBack(c.tier))).then(async u => { const im = new Image(); im.alt = ""; im.src = u; try { await im.decode(); } catch (e) {} rear.querySelector(".fcin").append(im); }).catch(() => {});
    let on = false, busy = false;
    const go = async () => {
      if (busy) return; busy = true; await art; if (!turn.isConnected) return;
      on = !on; snd.flip(); turn.classList.toggle("on", on); front.inert = on; rear.inert = !on; b.setAttribute("aria-pressed", on);
      // One side shows at a time. They swap while the card is edge on and can't be seen, so there's never a mix of the two.
      if (!calm() && turn.animate) {
        const o = { duration: 620 }, d = on ? 1 : -1, out = on ? front : rear, into = on ? rear : front, at = .44;
        out.animate([{ opacity: 1 }, { opacity: 1, offset: at }, { opacity: 0, offset: at }, { opacity: 0 }], o); into.animate([{ opacity: 0 }, { opacity: 0, offset: at }, { opacity: 1, offset: at }, { opacity: 1 }], o);
        try { await turn.animate([{ transform: "rotateY(0deg) scale(1)", easing: "cubic-bezier(.5, 0, .9, .6)" }, { transform: `rotateY(${90 * d}deg) scale(.93)`, offset: at }, { transform: `rotateY(${-90 * d}deg) scale(.93)`, offset: at, easing: "cubic-bezier(.15, .6, .3, 1)" }, { transform: "rotateY(0deg) scale(1)" }], o).finished; } catch (e) {}
      }
      busy = false;
    };
    b.onclick = go; $("cBack").onclick = async () => { await go(); b.focus({ preventScroll: true }); };
  }
  // One of your own cards: put it up for sale or for trades. With more than one copy, you pick which.
  async function ownCard(c) {
    const box = $("packBox"); stopIdle(); box.scrollTop = 0; let owners = c.owners || null, pick = 0, quick = 0; // pick: 0 is the one in the collection
    box.innerHTML = `${packX}${back("cards", dup.on ? "Duplicates" : "Collection")}${flipCard(c)}<div class="pres"><p class="ptier t-${c.tier}">${TIER_NAME[c.tier]}</p><h2>${esc(c.title)}</h2><p class="note" id="mkInfo">&nbsp;</p></div>
      <div id="mkCopies"></div>
      <form class="msell" id="mkSell" novalidate><label for="mkPrice">Your price in coins</label><div class="mrow"><input id="mkPrice" type="number" inputmode="numeric" min="1" max="5000000" step="1" placeholder="100" autocomplete="off"><button class="btn primary">Sell it</button></div>
      <p class="note">Any price you like. Players can also offer you trades.</p><div class="mrow mtwo"><button type="button" class="btn" id="mkSwapOnly">Trades only, no price</button>${packs.showcase ? `<button type="button" class="btn" id="mkAuc">Auction it</button>` : ""}</div></form><div id="auSlot"></div>
      <div class="pacts mact2">${packs.showcase ? `<button type="button" class="btn" id="mkShow"></button>` : ""}<button type="button" class="btn" data-find="${c.id}" data-name="${esc(c.title)}">See it on the market</button><button type="button" class="btn" data-film="${c.id}">About this film</button></div>`;
    flips(c);
    if ($("mkAuc")) $("mkAuc").onclick = () => { snd.lift(); $("mkSell").classList.add("hide"); ex.auctionForm($("auSlot"), c, () => owners ? owners[pick] : null, () => { $("auSlot").innerHTML = ""; $("mkSell").classList.remove("hide"); }); };
    const drawShow = () => { const b = $("mkShow"); if (b) b.textContent = packs.showcase.includes(c.id) ? "Take off showcase" : "Add to showcase"; }; drawShow();
    if ($("mkShow")) $("mkShow").onclick = async () => { const on = !packs.showcase.includes(c.id); if (on && packs.showcase.length >= 5) { toast("Your showcase is full. Take one of its 5 cards off first."); return; } try { await rpc("set_showcase", { p_film: c.id, p_on: on }); packs.showcase = on ? [...packs.showcase, c.id] : packs.showcase.filter(x => x !== c.id); on ? snd.add(4) : snd.remove(); toast(on ? "It's on your profile now." : "It's off your profile."); drawShow(); } catch (e) { toast(e.message); } };
    const worth = () => quick * (owners[pick] < 0 ? SHINE : 1);
    const drawCopies = () => {
      const el = $("mkCopies"); if (!el || !owners) return; setOwn(owners[pick]);
      const seen = new Map(); owners.slice(1).forEach((o, i) => { if (!seen.has(o)) seen.set(o, { i: i + 1, n: 0 }); seen.get(o).n++; });
      el.innerHTML = `${owners.length < 2 ? "" : `<div class="mcopies" role="group" aria-label="Which copy"><button type="button" data-copy="0" aria-pressed="${!pick}"><b class="${ownCls(owners[0])}">${ownTxt(owners[0])}</b><small>In your collection</small></button>${[...seen].sort((a, b) => byOwn(a[0], b[0])).map(([o, x]) => `<button type="button" data-copy="${x.i}" aria-pressed="${owners[pick] === o && pick > 0}"><b class="${ownCls(o)}">${ownTxt(o)}</b><small>Duplicate${x.n > 1 ? ` ×${x.n}` : ""}</small></button>`).join("")}</div>`}
        <div class="pacts mact3"><button type="button" class="btn" id="dupSell">Quick sell for ${coinIco}${num(worth())}</button>${pick && owners[pick] !== owners[0] ? `<button type="button" class="btn" id="dupKeep">Swap into my collection</button>` : ""}</div>`;
      el.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => { pick = +b.dataset.copy; snd.tab(); drawCopies(); });
      if ($("dupSell")) twice($("dupSell"), `Tap again to sell for ${coinIco}${num(worth())}`, async () => { const r = await rpc("quick_sell_cards", { p_films: [c.id], p_owners: [owners[pick]], p_kept: !pick }); snd.buy(); toast(`Sold for ${nCoins(r.got)}.`); owners.splice(pick, 1); if (!pick) owners.sort(byOwn); pick = owners.length > 1 ? 1 : 0; await loadPacks(); if (!$("mkInfo")) return; if (owners.length) { info(); drawCopies(); } else { tab = "cards"; render(); box.scrollTop = 0; } });
      if ($("dupKeep")) $("dupKeep").onclick = async () => { const o = owners[pick]; try { await rpc("card_keep", { p_film: c.id, p_owner: o }); owners.splice(pick, 1); owners.unshift(o); pick = 0; snd.lift(); toast(`Your ${ownTxt(o)} copy is in your collection now.`); drawCopies(); } catch (e) { toast(e.message); } };
    };
    const list = async price => {
      box.querySelectorAll("#mkSell button").forEach(b => b.disabled = true);
      try { await rpc("market_list", { p_film: c.id, p_price: price, p_owner: owners ? owners[pick] : null }); snd.list(); toast(price ? `${c.title} is up for sale for ${nCoins(price)}.` : `${c.title} is open to trades.`); tab = "market"; mk.view = "mine"; await loadPacks(); render(); box.scrollTop = 0; }
      catch (e) { toast(e.message); box.querySelectorAll("#mkSell button").forEach(b => b.disabled = false); }
    };
    $("mkSell").onsubmit = e => { e.preventDefault(); const v = Math.round(+$("mkPrice").value); if (!(v >= 1 && v <= 5000000)) { toast("Pick a price from 1 to 5,000,000 coins."); $("mkPrice").focus(); return; } list(v); };
    $("mkSwapOnly").onclick = () => list(null);
    let p = null; const info = () => { $("mkInfo").textContent = [`You have ${owners ? owners.length : p.copies}.`, p.low ? `Cheapest on the market: ${nCoins(p.low)}.` : "None for sale right now.", p.last ? `Last sold for ${num(p.last)}.` : ""].filter(Boolean).join(" "); };
    try {
      p = await rpc("market_price", { p_film: c.id }); if (!$("mkInfo") || !$("mkSell")) return;
      owners = p.owners; quick = p.quick; if (owners && owners.length > 1) pick = owners.indexOf(Math.max(...owners.slice(1)), 1); info(); drawCopies();
      if (p.last || p.low) $("mkPrice").placeholder = p.last || p.low;
    } catch (e) {}
  }

  /* ---------- market ---------- */
  const mtabs = () => `<div class="ptabs msub" role="group" aria-label="Market">${[["browse", "Browse"], ...(packs.showcase ? [["auctions", "Auctions"]] : []), ["mine", "My market"]].map(([k, n]) => `<button type="button" data-mview="${k}" aria-pressed="${mk.view === k}">${n}${k === "mine" && packs.news - packs.offers ? `<i class="pdot">${packs.news - packs.offers}</i>` : ""}</button>`).join("")}</div>`;
  const priceTag = l => l.price ? `${coinIco}${num(l.price)}` : "Trades only";
  let listings = new Map(), mseq = 0;
  function renderMarket() {
    const sel = (id, v, name, o) => `<select id="${id}" aria-label="${name}">${o.map(([k, n]) => `<option value="${k}" ${k === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
    $("packBox").innerHTML = `${head()}${mtabs()}
      ${mk.film ? `<p class="mfilter">Showing <b>${esc(mk.filmName)}</b> <button type="button" class="link" data-mclear>Show everything</button></p>` : search("mkQ", mk.q, "Search the market")}
      <div class="mrow msel">${sel("mkTier", mk.tier, "Card type", [["", "All cards"], ...TIERS])}${sel("mkSort", mk.sort, "Order", [["new", "Newest"], ["low", "Cheapest"], ["high", "Dearest"]])}</div>
      <div class="pgrid mgrid" id="mkGrid"><p class="note">Loading…</p></div><button class="btn dmore hide" id="mkMore">Show more</button>`;
    const q = $("mkQ"); if (q) q.oninput = () => later(() => { mk.q = q.value.trim(); loadMarket(0); });
    $("mkTier").onchange = e => { mk.tier = e.target.value; loadMarket(0); }; $("mkSort").onchange = e => { mk.sort = e.target.value; loadMarket(0); };
    loadMarket(0);
  }
  async function loadMarket(from) {
    const seq = ++mseq, grid = $("mkGrid"); if (!grid) return;
    let list; try { list = await rpc("market_browse", { p_q: mk.film ? null : mk.q || null, p_tier: mk.tier || null, p_sort: mk.sort, p_film: mk.film, p_offset: from }); } catch (e) { if (seq === mseq) grid.innerHTML = `<p class="note">Couldn't load the market. ${esc(e.message)}</p>`; return; }
    if (seq !== mseq || grid !== $("mkGrid")) return;
    if (!from) { grid.innerHTML = ""; listings.clear(); }
    list.forEach(l => listings.set(l.id, l));
    grid.insertAdjacentHTML("beforeend", list.map(l => `<div class="mitem">${cardHtml({ ...l.card, sh: l.owner < 0 }, `data-listing="${l.id}"`)}<p class="mprice">${priceTag(l)}</p><p class="mown ${ownCls(l.owner)}">${ownTxt(l.owner)}</p><p class="mwho">${l.mine ? "Yours" : l.offered ? "Trade sent" : esc(l.seller)}</p></div>`).join(""));
    if (!from && !list.length) grid.innerHTML = `<p class="note">${mk.film || mk.q || mk.tier ? "Nothing like that for sale right now." : "Nothing for sale yet. Open a card in your collection to put the first one up."}</p>`;
    const more = $("mkMore"); more.classList.toggle("hide", list.length < 40); more.onclick = () => loadMarket(from + 40);
  }
  // Anything that can't be undone asks for a second tap
  const twice = (b, sure, go) => { let armed = 0; const was = b.innerHTML; b.onclick = async () => { if (!armed) { snd.arm(); b.innerHTML = sure; armed = setTimeout(() => { armed = 0; if (b.isConnected) b.innerHTML = was; }, 3500); return; } clearTimeout(armed); armed = 0; b.disabled = true; try { await go(); } catch (e) { toast(isNetErr(e) ? "You lost connection. Check your market before trying again." : e.message); b.disabled = false; b.innerHTML = was; } }; };
  function listing(l) {
    const box = $("packBox"), c = l.card, short = (l.price || 0) - packs.coins; box.scrollTop = 0;
    box.innerHTML = `${packX}${back("market", "Market")}${flipCard({ ...c, owner: l.owner })}<div class="pres"><p class="ptier t-${c.tier}">${TIER_NAME[c.tier]}</p><h2>${esc(c.title)}</h2>
      <p class="note">${l.mine ? "Your card" : `Sold by <button type="button" class="link" data-who="${esc(l.seller)}">${esc(l.seller)}</button>`} · ${l.have ? `You have ${l.have}` : "You don't have this one"}</p><p class="mown ${ownCls(l.owner)}">${ownTxt(l.owner)}</p></div>
      <div class="pacts">${l.mine ? `<button class="btn" data-mview="mine">Go to My market</button>` : `${l.price ? (short > 0 ? `<p class="note pshort">It costs ${nCoins(l.price)}. You need ${num(short)} more.</p>` : `<button class="btn primary" id="mkBuy">Buy for ${coinIco}${num(l.price)}</button>`) : ""}
      ${l.offered ? `<p class="note pshort">You've sent a trade. It's in My market.</p>` : `<button class="btn ${l.price ? "" : "primary"}" id="mkOffer">Trade</button>`}`}<button class="btn" data-film="${c.id}">About this film</button></div>`;
    flips({ ...c, owner: l.owner });
    if ($("mkBuy")) twice($("mkBuy"), `Tap again to buy for ${coinIco}${num(l.price)}`, async () => {
      const r = await rpc("market_buy", { p_id: l.id, p_price: l.price }); packs.coins = r.coins; snd.buy(); if (!calm() && ["gold", "legend", "mythic"].includes(c.tier)) confetti();
      toast(r.copies > 1 ? `${c.title} is yours. You now have ${r.copies}.` : `${c.title} is yours.`); await loadPacks(); tab = "cards"; tier = null; query = ""; render(); box.scrollTop = 0;
    });
    if ($("mkOffer")) $("mkOffer").onclick = () => { snd.lift(); offer(l); };
  }
  // Two sides, each with up to 10 cards, and coins on one of them. Used for trades on the market, offers to a player and counter offers.
  // Every copy is picked by its owner number, so each tile is one film with one number.
  const split = list => list.flatMap(c => { const n = new Map(); (c.owners || [1]).forEach(o => n.set(o, (n.get(o) || 0) + 1)); return [...n].sort((a, b) => b[0] - a[0]).map(([o, k]) => ({ ...c, owner: o, copies: k, owners: null })); });
  const keyOf = c => `${c.id}:${c.owner}`;
  function editor({ title, who, goBack, fixed, give = [], get = [], coin = 0, ask = false, twoWay, note, loadGet, sendTxt, send }) {
    const box = $("packBox"), MAX = 10, w = esc(who), known = new Map(); let side = twoWay ? "get" : "give", q = "", seq = 0, stock = new Map(); box.scrollTop = 0;
    if (!get.length) side = "give";
    const picks = { give: [...give], get: [...get] }; [...give, ...get].forEach(c => known.set(keyOf(c), c));
    const count = k => picks[k].length + (k === "get" && fixed ? 1 : 0), has = (k, key) => picks[k].filter(c => keyOf(c) === key).length;
    box.innerHTML = `${packX}<button type="button" class="link pback" id="ofBack">‹ Back</button><h2>${title}</h2>
      <div class="tside"><h3>You give <small id="ofN1"></small></h3><div class="mpicked" id="ofGive" aria-live="polite"></div></div>
      <div class="tside"><h3>You get <small id="ofN2"></small></h3><div class="mpicked" id="ofGet" aria-live="polite"></div></div>
      <div class="ptabs msub" role="group" aria-label="Whose cards"><button type="button" data-side="give">Your cards</button><button type="button" data-side="get">${w}'s cards</button></div>
      ${search("ofQ", "", "Search cards")}<div class="pgrid mpick" id="ofGrid"></div>
      ${note ? `<label class="ofnote" for="ofNote">Add a message <small id="ofLeft">Optional</small></label><textarea id="ofNote" maxlength="150" rows="2" placeholder="Say something to ${w}"></textarea>` : ""}
      <p class="note">Your cards and coins are held until ${w} answers. You can take them back any time.</p>
      <div class="mfoot"><label for="ofCoins"><span id="ofCoinL">Add coins to sweeten the deal</span> <small>You have ${num(packs.coins)}</small></label>
        ${twoWay ? `<div class="mask" role="group" aria-label="Who adds coins"><button type="button" data-ask="">You add coins</button><button type="button" data-ask="1">You ask for coins</button></div>` : ""}
        <div class="mrow"><input id="ofCoins" type="number" inputmode="numeric" min="0" max="5000000" step="1" placeholder="0" autocomplete="off" value="${coin || ""}"><button class="btn primary" id="ofSend">${sendTxt}</button></div></div>`;
    $("ofBack").onclick = () => { snd.put(); goBack(); };
    const coins = () => Math.round(+$("ofCoins").value || 0);
    const pile = (k, lead) => {
      const c = coins(), t = picks[k].map((x, i) => `<button type="button" class="mrm" data-rm="${i}" aria-label="Take out ${esc(x.title)}, ${ownTxt(x.owner)}" title="Take out">${thumb({ ...x, copies: 0 })}</button>`).join(""), here = c > 0 && ask === (k === "get");
      return lead || t || here ? `${lead}${t}${here ? `<span class="mcoins">${lead || t ? "+ " : ""}${coinIco}${num(c)}</span>` : ""}` : `<p class="note">${k === "give" ? "Pick cards below, add coins, or both." : "Pick what you want back."}</p>`;
    };
    const draw = () => {
      $("ofGive").innerHTML = pile("give", ""); $("ofGet").innerHTML = pile("get", fixed ? thumb({ ...fixed, copies: 0 }) : "");
      $("ofN1").textContent = `${count("give")} of ${MAX} cards`; $("ofN2").textContent = `${count("get")} of ${MAX} cards`;
      box.querySelectorAll("[data-side]").forEach(b => b.setAttribute("aria-pressed", b.dataset.side === side));
      box.querySelectorAll("[data-ask]").forEach(b => b.setAttribute("aria-pressed", !!b.dataset.ask === ask));
      box.querySelectorAll("#ofGrid [data-pick]").forEach(b => b.classList.toggle("on", has(side, b.dataset.pick) > 0));
    };
    const load = async () => {
      const n = ++seq, k = side; let list; try { list = split(k === "give" ? await rpc("my_cards", { p_tier: null, p_offset: 0, p_limit: 120, p_q: q || null }) : await loadGet(q || null)); } catch (e) { if (n === seq && $("ofGrid")) $("ofGrid").innerHTML = `<p class="note">Couldn't load those cards. ${esc(e.message)}</p>`; return; }
      const g = $("ofGrid"); if (n !== seq || !g) return; stock = new Map(list.map(c => [keyOf(c), c.copies])); list.forEach(c => known.set(keyOf(c), c));
      g.innerHTML = list.map(c => cardHtml(c, `data-pick="${keyOf(c)}"`)).join("") || `<p class="note">${q ? "No cards match that." : k === "give" ? "You don't have any cards to trade yet, but you can offer coins." : `${w} doesn't have any other cards to show.`}</p>`; g.scrollTop = 0; draw();
    };
    box.querySelectorAll("[data-side]").forEach(b => b.onclick = () => { if (b.dataset.side === side) return; side = b.dataset.side; q = $("ofQ").value = ""; $("ofGrid").innerHTML = `<p class="note">Loading…</p>`; draw(); load(); });
    box.querySelectorAll("[data-ask]").forEach(b => b.onclick = () => { ask = !!b.dataset.ask; $("ofCoinL").textContent = ask ? "Ask for coins as well" : "Add coins to sweeten the deal"; snd.tab(); draw(); });
    if (ask) $("ofCoinL").textContent = "Ask for coins as well";
    $("ofQ").oninput = e => later(() => { q = e.target.value.trim(); load(); }); $("ofCoins").oninput = draw;
    if (note) $("ofNote").oninput = e => { $("ofLeft").textContent = e.target.value ? `${150 - e.target.value.length} left` : "Optional"; };
    $("ofGrid").onclick = e => { const b = e.target.closest("[data-pick]"); if (!b) return; const key = b.dataset.pick; if (count(side) >= MAX) { toast(`That's ${MAX} cards, the most for each side.`); return; } if (has(side, key) >= stock.get(key)) { toast(side === "give" ? "That's all the copies you have." : `That's all the copies ${who} has.`); return; } picks[side].push(known.get(key)); snd.add(count(side) - 1); draw(); };
    [["ofGive", "give"], ["ofGet", "get"]].forEach(([el, k]) => $(el).onclick = e => { const b = e.target.closest("[data-rm]"); if (!b) return; picks[k].splice(+b.dataset.rm, 1); snd.remove(); draw(); });
    $("ofSend").onclick = async () => {
      const c = coins(), have = Math.min(packs.coins, 5000000), ids = k => picks[k].map(x => x.id), own = k => picks[k].map(x => x.owner);
      if (c < 0 || c > 5000000) { toast("You can use up to 5,000,000 coins."); return; } if (!ask && c > have) { toast(`You have ${nCoins(packs.coins)}.`); return; }
      if (!picks.give.length && !(c && !ask)) { toast("Add a card or some coins to your side."); return; } if (!count("get") && !(c && ask)) { toast("Pick something you want back."); return; }
      if (!picks.give.length && !count("get")) { toast("Add at least one card."); return; }
      $("ofSend").disabled = true;
      try { await send({ give: ids("give"), giveO: own("give"), get: ids("get"), getO: own("get"), pay: ask ? 0 : c, want: ask ? c : 0, note: note ? $("ofNote").value : null }); snd.send(); await loadPacks(); render(); box.scrollTop = 0; } catch (e) { toast(isNetErr(e) ? "You lost connection. Check your offers before trying again." : e.message); if ($("ofSend")) $("ofSend").disabled = false; }
    };
    draw(); load();
  }
  const offer = l => editor({ title: `Trade with ${esc(l.seller)}`, who: l.seller, goBack: () => listing(l), fixed: { ...l.card, owner: l.owner }, sendTxt: "Send trade", loadGet: q => rpc("trade_cards", { p_id: l.id, p_q: q }),
    send: async o => { await rpc("market_offer", { p_id: l.id, p_cards: o.give, p_owners: o.giveO, p_coins: o.pay, p_wants: o.get, p_want_owners: o.getO }); toast(`Trade sent to ${l.seller}.`); mk.view = "mine"; tab = "market"; } });
  const theirs = async (who, q) => (await rpc("player_cards", { p_username: who, p_q: q, p_limit: 120 })).cards;
  const direct = (o, who, counter, msg) => rpc("offer_send", { p_to: who, p_give: o.give, p_give_owners: o.giveO, p_want: o.get, p_want_owners: o.getO, p_give_coins: o.pay, p_want_coins: o.want, p_note: o.note, p_counter: counter }).then(() => { toast(msg); tab = "offers"; });

  /* ---------- offers to a player ---------- */
  // Someone else's card, opened from their profile
  async function theirCard(who, c) {
    if (getMe() && !packs) await loadPacks();
    closeAll(); $("packOv").classList.remove("hide"); const box = $("packBox"); stopIdle(); box.scrollTop = 0; const list = split([c]).sort((a, b) => byOwn(a.owner, b.owner)); let cur = list.find(x => x.owner === (c.owners || [1])[0]) || list[0];
    box.innerHTML = `${packX}<button type="button" class="link pback" data-who="${esc(who)}">‹ ${esc(who)}</button>${flipCard(c)}<div class="pres"><p class="ptier t-${c.tier}">${TIER_NAME[c.tier]}</p><h2>${esc(c.title)}</h2><p class="note">In ${esc(who)}'s collection</p></div><div id="mkCopies"></div>
      <div class="pacts">${getMe() ? `<button class="btn primary" id="ofMake">Make an offer</button>` : `<button class="btn primary" data-su>Create an account to make an offer</button>`}<button class="btn" data-film="${c.id}">About this film</button></div>`;
    flips({ ...c, owner: cur.owner });
    const drawC = () => { setOwn(cur.owner); if (list.length < 2) { $("mkCopies").innerHTML = `<p class="mown ${ownCls(cur.owner)}">${ownTxt(cur.owner)}</p>`; return; } $("mkCopies").innerHTML = `<div class="mcopies" role="group" aria-label="Which copy">${list.map((x, i) => `<button type="button" data-copy="${i}" aria-pressed="${x === cur}"><b class="${ownCls(x.owner)}">${ownTxt(x.owner)}</b><small>${x.copies > 1 ? `${x.copies} copies` : "1 copy"}</small></button>`).join("")}</div>`; $("mkCopies").querySelectorAll("[data-copy]").forEach(b => b.onclick = () => { cur = list[+b.dataset.copy]; snd.tab(); drawC(); }); };
    drawC();
    if ($("ofMake")) $("ofMake").onclick = () => { if (!packs) { toast("Couldn't load your cards. Try again in a moment."); return; } snd.lift(); editor({ title: `Offer to ${esc(who)}`, who, goBack: () => theirCard(who, c), get: [{ ...cur, copies: 0 }], note: true, sendTxt: "Send offer", loadGet: q => theirs(who, q), send: o => direct(o, who, null, `Offer sent to ${who}.`) }); };
  }
  // The card section on a player's profile
  async function profileCards(el, who) {
    if (!el) return; let t = "", q = "", n = 0, seq = 0; const got = new Map();
    const load = async from => {
      const s = ++seq; let d; try { d = await rpc("player_cards", { p_username: who, p_tier: t || null, p_q: q || null, p_offset: from, p_limit: from ? 24 : 12 }); } catch (e) { if (!from) el.innerHTML = ""; return; }
      if (s !== seq || !el.isConnected) return;
      if (!el.firstChild) {
        el.className = "pfcards"; const none = d.hidden ? `${esc(who)} keeps their collection private.` : !d.total ? `${esc(who)} doesn't have any cards yet.` : "";
        el.innerHTML = `<h3>Card collection ${d.total ? `<small>${num(d.total)} card${d.total === 1 ? "" : "s"}</small>` : ""}</h3>${none ? `<p class="note">${none}</p>` : `<p class="note">Tap a card to make an offer for it.</p>${d.total > 12 ? `<div class="mrow msel"><select aria-label="Card type">${[["", "All cards"], ...TIERS.filter(([k]) => d.tiers[k])].map(([k, x]) => `<option value="${k}">${x}${k ? `: ${num(d.tiers[k])}` : ""}</option>`).join("")}</select><input type="search" class="psearch" placeholder="Search" aria-label="Search their cards" autocomplete="off"></div>` : ""}<div class="pgrid"></div><button type="button" class="btn dmore hide">Show more</button>`}${getMe() ? `<p class="pfblock"><button type="button" class="link" data-blk="${d.blocked ? "" : "1"}">${d.blocked ? "Unblock offers from this player" : "Block offers from this player"}</button></p>` : ""}`;
        const sel = el.querySelector("select"), se = el.querySelector("input"), more = el.querySelector(".dmore"), blk = el.querySelector("[data-blk]");
        if (sel) sel.onchange = () => { t = sel.value; load(0); }; if (se) se.oninput = e => { e.stopPropagation(); later(() => { q = se.value.trim(); load(0); }); }; if (more) more.onclick = () => load(n);
        if (blk) blk.onclick = async () => { const on = !!blk.dataset.blk; blk.disabled = true; try { await rpc("block_player", { p_username: who, p_on: on }); blk.dataset.blk = on ? "" : "1"; blk.textContent = on ? "Unblock offers from this player" : "Block offers from this player"; toast(on ? `${who} can't send you offers any more.` : `${who} can send you offers again.`); loadPacks(); } catch (e) { toast(e.message); } blk.disabled = false; };
        const g = el.querySelector(".pgrid"); if (g) g.onclick = e => { const b = e.target.closest("[data-their]"); if (b) { e.stopPropagation(); snd.lift(); theirCard(who, got.get(+b.dataset.their)); } };
      }
      const g = el.querySelector(".pgrid"); if (!g) return; if (!from) { g.innerHTML = ""; n = 0; } n += d.cards.length; d.cards.forEach(c => got.set(c.id, c));
      g.insertAdjacentHTML("beforeend", d.cards.map(c => cardHtml({ ...c, copies: 0 }, `data-their="${c.id}"`)).join("") || (from ? "" : `<p class="note">No cards match that.</p>`)); el.querySelector(".dmore").classList.toggle("hide", d.cards.length < (from ? 24 : 12));
    };
    load(0);
  }
  const ONEWS = { d_offer: n => `${n.w} made you an offer for <b>${esc(n.title)}</b>.`, d_counter: n => `${n.w} sent you a counter offer.`, d_yes: n => `${n.w} accepted your offer for <b>${esc(n.title)}</b>.`, d_no: n => `${n.w} turned down your offer for <b>${esc(n.title)}</b>.` };
  async function renderOffers() {
    const box = $("packBox"); box.innerHTML = `${head()}<div id="ofMine"><p class="note">Loading…</p></div>`;
    let d; try { d = await rpc("offers_mine"); } catch (e) { if ($("ofMine")) $("ofMine").innerHTML = `<p class="note">Couldn't load your offers. ${esc(e.message)}</p>`; return; }
    packs.news -= packs.offers; packs.offers = 0; renderPacksBtn(); const el = $("ofMine"); if (!el) return; const dot = box.querySelector('[data-tab="offers"] .pdot'); if (dot) dot.remove();
    const msg = o => o.note ? `<p class="ofmsg">${esc(o.note)}</p>` : "", tag = o => o.counter ? `<i class="oftag">Counter offer</i>` : "";
    el.innerHTML = `<h3 class="dayh">Offers for you <small>${d.got.length}</small></h3>${d.got.map(o => `<div class="moffer"><p><button type="button" class="link" data-who="${esc(o.who)}">${esc(o.who)}</button> ${o.counter ? "sent a counter offer" : "made you an offer"} <small class="ofago">${ago(o.at)}</small></p>${msg(o)}${sideHtml("You get", o.give, o.give_coins)}${sideHtml("You give", o.want, o.want_coins)}<div class="mrow of3"><button class="btn primary" data-oyes="${o.id}">Accept</button><button class="btn" data-ocount="${o.id}">Counter</button><button class="btn" data-ono="${o.id}">Reject</button></div></div>`).join("") || `<p class="note">No offers right now. To make one, open a player's profile and tap a card you like.</p>`}
      ${d.sent.length ? `<h3 class="dayh">Offers you've sent <small>${d.sent.length}</small></h3>${d.sent.map(o => `<div class="moffer sent"><div class="mtop"><div><b>To <button type="button" class="link" data-who="${esc(o.who)}">${esc(o.who)}</button> ${tag(o)}</b><p class="mwho">${ago(o.at)}</p></div><button class="btn" data-oback="${o.id}">Take back</button></div>${msg(o)}${sideHtml("You give", o.give, o.give_coins)}${sideHtml("You get", o.want, o.want_coins)}</div>`).join("")}` : ""}
      ${d.news.length ? `<h3 class="dayh">What's happened</h3><ul class="mnews">${d.news.map(n => `<li class="${n.fresh ? "fresh" : ""}"><span>${(ONEWS[n.kind] || (() => ""))({ ...n, w: n.who ? esc(n.who) : "Someone" })}</span><small>${ago(n.at)}</small></li>`).join("")}</ul>` : ""}`;
    const redo = async () => { await loadPacks(); if (tab === "offers" && $("ofMine")) renderOffers(); };
    const act = (sel, fn, arg, txt) => el.querySelectorAll(`[data-${sel}]`).forEach(b => b.onclick = async () => { b.disabled = true; try { await rpc(fn, arg(+b.dataset[sel])); sel === "ono" ? snd.no() : snd.home(); toast(txt); } catch (e) { toast(e.message); } redo(); });
    act("ono", "offer_answer", id => ({ p_id: id, p_yes: false }), "Offer rejected."); act("oback", "offer_withdraw", id => ({ p_id: id }), "Your cards and coins are back with you.");
    el.querySelectorAll("[data-oyes]").forEach(b => twice(b, "Tap again", async () => { await rpc("offer_answer", { p_id: +b.dataset.oyes, p_yes: true }); snd.deal(); toast("Deal done. It's all in your collection."); redo(); }));
    // A counter starts from their offer turned round. What they put in is held with it, so it's added to what can be picked.
    el.querySelectorAll("[data-ocount]").forEach(b => b.onclick = () => { const o = d.got.find(x => x.id === +b.dataset.ocount), held = o.give.map(c => ({ ...c, copies: 1, owners: [c.owner] })); snd.lift();
      editor({ title: `Counter offer to ${esc(o.who)}`, who: o.who, goBack: () => render(), give: o.want, get: o.give, coin: o.give_coins || o.want_coins, ask: o.give_coins > 0, twoWay: true, note: true, sendTxt: "Send counter",
        loadGet: async q => { const l = await theirs(o.who, q); held.filter(c => !q || c.title.toLowerCase().includes(q.toLowerCase())).forEach(c => { const x = l.find(y => y.id === c.id); if (x) x.owners = [...x.owners, c.owner]; else l.unshift({ ...c }); }); return l; },
        send: x => direct(x, o.who, o.id, `Counter offer sent to ${o.who}.`) }); });
  }
  const ago = t => { const m = Math.max(0, (Date.now() - new Date(t)) / 60000); return m < 1 ? "just now" : m < 60 ? `${Math.floor(m)}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };
  const NEWS = { sold: n => `<b>${esc(n.title)}</b> sold to ${n.w} for ${nCoins(n.coins)}.`, offer: n => `${n.w} wants to trade for <b>${esc(n.title)}</b>.`, accepted: n => `${n.w} said yes to your trade for <b>${esc(n.title)}</b>.`, declined: n => `${n.w} turned down your trade for <b>${esc(n.title)}</b>.`, returned: n => `<b>${esc(n.title)}</b> left the market, so your trade came back.` };
  // Both sides of a trade, from the point of view of whoever is looking
  const names = list => { const n = new Map(); list.forEach(c => { const k = `${esc(c.title)} <i class="${ownCls(c.owner || 1)}">${ownTxt(c.owner || 1)}</i>`; n.set(k, (n.get(k) || 0) + 1); }); return [...n].map(([t, k]) => t + (k > 1 ? ` ×${k}` : "")).join(", "); };
  const sideHtml = (name, list, coins) => `<div class="mswap"><small>${name}</small>${list.map(thumb).join("")}${coins ? `<span class="mcoins">${list.length ? "+ " : ""}${coinIco}${num(coins)}</span>` : ""}${list.length ? `<p class="mnames">${names(list)}</p>` : ""}</div>`;
  const tradeHtml = (o, card, sent) => { const theirs = [{ ...card, owner: card.owner || o.owner || 1 }, ...o.wants]; return sent ? sideHtml("You give", o.cards, o.coins) + sideHtml("You get", theirs) : sideHtml("You get", o.cards, o.coins) + sideHtml("You give", theirs); };
  async function renderMine() {
    const box = $("packBox"); box.innerHTML = `${head()}${mtabs()}<div id="mkMine"><p class="note">Loading…</p></div>`;
    let d; try { d = await rpc("market_mine"); } catch (e) { if ($("mkMine")) $("mkMine").innerHTML = `<p class="note">Couldn't load your market. ${esc(e.message)}</p>`; return; }
    packs.news = packs.offers; renderPacksBtn(); const el = $("mkMine"); if (!el) return; box.querySelectorAll('[data-tab="market"] .pdot, [data-mview] .pdot').forEach(x => x.remove());
    el.innerHTML = `<div id="myAuc"></div><h3 class="dayh">On sale <small>${d.selling.length}</small></h3>${d.selling.map(l => `<div class="mline"><div class="mtop">${thumb({ ...l.card, owner: l.owner })}<div><b>${esc(l.card.title)}</b><p class="mown ${ownCls(l.owner)}">${ownTxt(l.owner)}</p><p class="mprice">${priceTag(l)}</p></div><button class="btn" data-cancel="${l.id}">Take back</button></div>
        ${l.offers.map(o => `<div class="moffer"><p><button type="button" class="link" data-who="${esc(o.who)}">${esc(o.who)}</button> wants to trade</p>${tradeHtml(o, { ...l.card, owner: l.owner })}<div class="mrow"><button class="btn primary" data-yes="${o.id}" data-wants="${o.wants.length}">Accept</button><button class="btn" data-no="${o.id}">No thanks</button></div></div>`).join("")}</div>`).join("") || `<p class="note">Nothing on sale. Open a card in your collection to sell it.</p>`}
      ${d.offers.length ? `<h3 class="dayh">Trades you've sent <small>${d.offers.length}</small></h3>${d.offers.map(o => `<div class="mline"><div class="mtop">${thumb(o.card)}<div><b>${esc(o.card.title)}</b><p class="mwho">from ${esc(o.seller)}</p></div><button class="btn" data-withdraw="${o.id}">Take back</button></div>${tradeHtml(o, o.card, true)}</div>`).join("")}` : ""}
      ${d.news.length ? `<h3 class="dayh">What's happened</h3><ul class="mnews">${d.news.map(n => `<li class="${n.fresh ? "fresh" : ""}"><span>${(NEWS[n.kind] || ex.NEWS[n.kind] || (() => ""))({ ...n, w: n.who ? esc(n.who) : "Someone" })}</span><small>${ago(n.at)}</small></li>`).join("")}</ul>` : ""}`;
    if (packs.showcase) ex.myAuctions($("myAuc"));
    const redo = async () => { await loadPacks(); if (tab === "market" && mk.view === "mine" && $("mkMine")) renderMine(); };
    const act = (sel, fn, arg, msg) => el.querySelectorAll(`[data-${sel}]`).forEach(b => b.onclick = async () => { b.disabled = true; try { await rpc(fn, arg(+b.dataset[sel])); sel === "no" ? snd.no() : snd.home(); toast(msg); } catch (e) { toast(e.message); } redo(); });
    act("cancel", "market_cancel", id => ({ p_id: id }), "It's back in your collection."); act("withdraw", "market_withdraw", id => ({ p_offer: id }), "Your cards and coins are back with you."); act("no", "market_answer", id => ({ p_offer: id, p_yes: false }), "Trade turned down.");
    el.querySelectorAll("[data-yes]").forEach(b => twice(b, "Tap again to trade", async () => { await rpc("market_answer", { p_offer: +b.dataset.yes, p_yes: true, p_wants: +b.dataset.wants }); snd.deal(); toast("Trade done. It's all in your collection."); redo(); }));
  }

  /* ---------- sounds ----------
     The tear and the burst of light are here. Everything else is a recording, played by packsound.js. */
  const A = f => (...a) => { const c = audio(); if (c) f(c, ...a); };
  const snd = Object.assign(makePackSound(audio, () => S.fx * S.fx * .66), {
    // foil giving way, a bit higher as it goes
    rip: A((c, p, v) => { noise(c, { dur: .05 + v * .05, gain: .1 + v * .12, freq: 1500 + p * 2600 + Math.random() * 900, sweep: 4200 + p * 3000, q: .9 }); if (Math.random() < .5) noise(c, { at: .015, dur: .02, gain: .16, freq: 6500, q: 2 }); }),
    burst: A(c => { noise(c, { dur: .5, gain: .26, freq: 1400, sweep: 7500, q: .6 }); tone(c, { f: 120, f2: 42, dur: .7, gain: .26 }); tone(c, { f: 784, at: .04, dur: .9, gain: .05, type: "triangle" }); tone(c, { f: 1174.7, at: .1, dur: .9, gain: .04, type: "triangle" }); }),
  });
  const buzz = p => { try { if (navigator.vibrate && !calm()) navigator.vibrate(p); } catch (e) {} };

  /* ---------- sparks, rings and flashbulbs ---------- */
  function makeFx(cv) {
    const x = cv.getContext("2d"); let bits = [], raf = 0, last = performance.now(), dead = false;
    const add = o => { if (bits.length < 520) bits.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: .98, life: 1, max: 1, size: 3, color: "#fff", kind: "spark", r: 0, vr: 0 }, o)); };
    (function frame(now) {
      if (dead) return; raf = requestAnimationFrame(frame);
      const dt = Math.min(2.2, (now - last) / 16.7), dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; last = now;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
      for (const b of bits) {
        b.life -= dt / 60; const k = Math.max(0, b.life / b.max); b.vy += b.g * dt; const dr = Math.pow(b.drag, dt); b.vx *= dr; b.vy *= dr; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
        x.globalCompositeOperation = b.kind === "foil" ? "source-over" : "lighter"; x.globalAlpha = Math.min(1, k * 2);
        if (b.kind === "ring") { x.strokeStyle = b.color; x.lineWidth = b.size * k; x.globalAlpha = k; x.beginPath(); x.arc(b.x, b.y, b.to * (1 - Math.pow(k, 2.4)), 0, 7); x.stroke(); }
        else if (b.kind === "flash") { const g = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.size); g.addColorStop(0, "#fff"); g.addColorStop(.12, "rgba(255,246,220,.8)"); g.addColorStop(1, "transparent"); x.fillStyle = g; x.globalAlpha = k; x.fillRect(b.x - b.size, b.y - b.size, b.size * 2, b.size * 2); }
        else if (b.kind === "foil" || b.kind === "shard") { x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.scale(1, Math.cos(b.r * 1.7)); x.fillStyle = b.color; if (b.kind === "foil") x.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * .66); else { x.beginPath(); x.moveTo(0, -b.size); x.lineTo(b.size * .45, b.size * .5); x.lineTo(-b.size * .4, b.size * .3); x.fill(); } x.restore(); }
        else { x.strokeStyle = b.color; x.lineWidth = b.size * k; x.lineCap = "round"; x.beginPath(); x.moveTo(b.x, b.y); x.lineTo(b.x - b.vx * 2.4, b.y - b.vy * 2.4); x.stroke(); }
      }
      bits = bits.filter(b => b.life > 0);
    })(last);
    const rnd = (a, b) => a + Math.random() * (b - a), any = l => l[Math.floor(Math.random() * l.length)];
    return {
      tear(px, py, dir, colors, n, foil) { for (let i = 0; i < n; i++) { const t = rnd(.25, .7); add({ x: px, y: py + rnd(-4, 4), vx: dir * rnd(-1, 6), vy: rnd(-7, -1), g: .22, life: t, max: t, size: rnd(1, 2.8), color: any(colors) }); } if (Math.random() < .5) add({ kind: "foil", x: px, y: py, vx: rnd(-2, 3) * dir, vy: rnd(-5, -2), g: .16, life: 1.3, max: 1.3, size: rnd(4, 9), color: any(foil), r: rnd(0, 6), vr: rnd(-.2, .2) }); },
      burst(px, py, colors, n, v = 11, kind = "spark") { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = v * rnd(.25, 1), t = rnd(.5, 1.3); add({ kind, x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: kind === "spark" ? .07 : .1, drag: .965, life: t, max: t, size: kind === "spark" ? rnd(1.5, 3.6) : rnd(6, 16), color: any(colors), r: rnd(0, 6), vr: rnd(-.15, .15) }); } },
      ring(px, py, color, to, size = 14, life = .8) { add({ kind: "ring", x: px, y: py, color, to, size, life, max: life, drag: 1 }); },
      flash(px, py, size) { add({ kind: "flash", x: px, y: py, size, life: .28, max: .28 }); },
      stop() { dead = true; cancelAnimationFrame(raf); },
    };
  }

  /* ---------- opening a pack ---------- */
  const LIGHT = { bronze: [1, .62, .34], silver: [.82, .9, 1], gold: [1, .78, .25], legend: [1, .5, .22], mythic: [.72, .45, 1] };
  const SPARK = { bronze: ["#ffb877", "#d08c56", "#fff"], silver: ["#fff", "#cfe2ff", "#aeb9c9"], gold: ["#ffe08a", "#f0c04c", "#fff"], legend: ["#ffb35e", "#ff7a4a", "#ffe9a8", "#fff"], mythic: ["#ff9ad5", "#c79bff", "#7fd6ff", "#9dffd9", "#ffe59a"] };
  let show = null; // the opening that's on screen
  function endShow() { if (!show) return; const s = show; show = null; s.off = true; snd.cut(.45); duck(false); s.kill.forEach(f => { try { f(); } catch (e) {} }); $("packShow").classList.add("hide"); $("packShow").innerHTML = ""; }
  async function openPack(how) { // free, buy or ten, or { type, get } for a card that comes from an exchange
    const given = how.get ? how : null, free = how === "free", ten = how === "ten", type = given ? given.type : free ? "red" : wearing(kind), bits3 = given ? KINDS[type][2] : K(free ? "red" : kind)[2];
    stopIdle(); endShow();
    const run = show = { off: false, kill: [], skip: false, given }, el = $("packShow"), g = window.gsap, quiet = calm() || !g;
    const RANK = ["bronze", "silver", "gold", "legend", "mythic"], best = l => l.slice().sort((a, b) => RANK.indexOf(b.card.tier) - RANK.indexOf(a.card.tier) || (b.owner < 0) - (a.owner < 0) || (b.card.rating || 0) - (a.card.rating || 0));
    // ten packs open as one: the best card gets the show, then all ten are laid out
    const get = () => given ? given.get() : ten ? rpc("open_ten_packs", { p_kind: type }).then(r => { const all = best(r.cards); return { ...all[0], coins: r.coins, all }; }) : rpc("open_pack", { p_free: free, p_kind: type });
    const fail = async e => { if (run.off) return; toast(isNetErr(e) ? "You lost connection. If you were charged, your cards will be in your collection." : e.message); endShow(); await loadPacks(); if (!$("packOv").classList.contains("hide")) render(); };
    const got = r => { packs.coins = r.coins; (r.all || [r]).forEach(x => { x.owner = x.owner || 1; x.card.sh = x.owner < 0; }); if (given) loadPacks(); if (free) packs.free = false; (r.all || [r]).forEach(x => { if (!x.dup) packs.owned[x.card.tier] = (packs.owned[x.card.tier] || 0) + 1; if (r.all && x.card.poster) new Image().src = TM + "w185" + x.card.poster; }); renderPacksBtn(); if (r.card.poster) { r.img = new Image(); r.img.src = TM + "w500" + r.card.poster; } return r; };
    if (!free && !given) snd.spend(); duck(true);
    audio(); el.className = "pshow"; el.innerHTML = `<div class="sbg"></div><div class="srays"></div><canvas class="scv" id="shFx"></canvas><div class="scard hide" id="shCard"></div><canvas class="scv" id="shGl"></canvas><div class="sover" id="shOver"></div><canvas class="scv hide" id="shLead"></canvas><div class="sflash" id="shFlash"></div>
      <div class="sbar"><button class="xbtn" id="shX" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div><button type="button" class="sgo hide" id="shRip">${matchMedia("(hover: hover)").matches ? "Click" : "Tap"} the pack to open ${ten ? "all 10" : "it"}</button><button type="button" class="btn sskip hide" id="shSkip">Skip</button><div class="sres hide" id="shRes"></div>`;
    $("shX").onclick = () => { sfx.close(); endShow(); render(); };
    let pack = null, back = "";
    if (!quiet) try { art3d = art3d || await import("./pack3d.js"); [pack, back] = await Promise.all([art3d.makePack($("shGl"), type), art3d.cardBack()]); } catch (e) { pack = null; }
    if (run.off) { if (pack) pack.stop(); return; }
    if (!pack) { try { const r = got(await get()); if (!run.off) (r.all ? tenResult : result)(run, r); } catch (e) { fail(e); } return; }
    run.kill.push(() => pack.stop());
    const fx = makeFx($("shFx")); run.kill.push(() => fx.stop());
    const s = pack.s, W = () => el.clientWidth, H = () => el.clientHeight;
    const size = () => { s.height = Math.min(H() * .6, W() * .8 / .65, 520); el.style.setProperty("--cw", `${Math.min(s.height * .65 * .8, H() * .5 * .625)}px`); }; size();
    addEventListener("resize", size); run.kill.push(() => removeEventListener("resize", size));
    const mid = () => H() * .46, unit = () => s.height / 2; // pixels in one unit of the pack
    s.y = (H() / 2 - mid()) / unit();
    const y0 = s.y; run.kill.push(() => g.killTweensOf(s));
    // timelines that a skip can jump to the end of
    const play = tl => new Promise(res => { if (run.off) return; run.jump = () => { tl.progress(1, true); tl.kill(); res(); }; run.kill.push(() => tl.kill()); if (run.skip) { run.jump(); return; } tl.eventCallback("onComplete", res); });
    const cue = (tl, f, at) => tl.call(() => { if (!run.off && !run.skip) f(); }, null, at);

    // it drops in
    snd.arrive(); g.from(s, { y: y0 + 2.4, rz: .5, duration: .75, ease: "back.out(1.25)" });
    const rip = $("shRip"); rip.classList.remove("hide");
    const wide = () => s.height * .65, tearY = () => H() / 2 - (s.y + .74) * unit(), leftX = () => W() / 2 - wide() / 2;
    let res = null, asked = null, done = false, lastTick = 0, cols = ["#ffe08a", "#fff", "#f0c04c"];
    const ask = () => asked = asked || get().then(r => { res = got(r); cols = SPARK[r.card.tier]; if (!run.off) g.to(s.glow, { 0: LIGHT[r.card.tier][0], 1: LIGHT[r.card.tier][1], 2: LIGHT[r.card.tier][2], duration: .35 }); return r; });
    const setTear = v => {
      if (v <= s.tear) return; const step = v - s.tear; s.tear = v; s.glowA = .35 + v * .85;
      if (v - lastTick > .028) { lastTick = v; snd.rip(v, Math.min(1, step * 14)); buzz(7); }
      fx.tear(s.dir > 0 ? leftX() + wide() * v : leftX() + wide() * (1 - v), tearY(), s.dir, cols, 3, bits3);
    };
    let opened = () => {};
    const skip = () => { if (run.skip) return; run.skip = true; snd.cut(); $("shSkip").classList.add("hide"); opened(); if (run.jump) run.jump(); };
    $("shSkip").onclick = skip; $("shSkip").classList.remove("hide");
    await new Promise(next => {
      const finish = opened = async () => {
        if (done) return; done = true; rip.classList.add("hide"); s.tx = s.ty = 0;
        const squeeze = g.to(s, { puff: 1.1, duration: .16, ease: "sine.inOut", yoyo: true, repeat: -1 }); run.kill.push(() => squeeze.kill());
        try { await ask(); } catch (e) { squeeze.kill(); fail(e); return; }
        squeeze.kill(); if (run.off) return; if (run.skip) { next(); return; }
        const o = { v: 0 }, tw = g.to(o, { v: 1, duration: .5, ease: "sine.in", onUpdate: () => setTear(o.v), onComplete: next }); run.kill.push(() => tw.kill());
        run.jump = () => { tw.kill(); next(); };
      };
      // one click or tap on the pack opens it. Until then it leans towards the pointer.
      const at = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
      const over = (x, y) => Math.abs(x - W() / 2) < wide() * .56 && Math.abs(y - mid()) < s.height * .54;
      el.onpointermove = e => { const [x, y] = at(e); s.tx = (x / W() - .5) * 1.4; s.ty = (y / H() - .5) * .9; el.style.cursor = over(x, y) ? "pointer" : ""; };
      el.onclick = e => { if (!done && !e.target.closest("button") && over(...at(e))) finish(); };
      rip.onclick = finish; rip.focus({ preventScroll: true });
    });
    el.onclick = el.onpointermove = null; el.style.cursor = "";
    if (run.off) return;

    // the strip flies, light pours out, the card rises
    const r = res, c = r.card, cd = $("shCard"), cx = () => W() / 2, colours = SPARK[c.tier];
    cd.innerHTML = `<div class="sturn"><div class="sback t-${c.tier}" style="background-image:url(${back})"></div><div class="sfront"><span class="fcard big t-${c.tier}${shCls(c)}">${face(c, true)}</span></div></div>`; cd.classList.remove("hide");
    if (r.all) cd.insertAdjacentHTML("afterbegin", [-3, 3, -2, 2, -1, 1].map(i => `<div class="sfan" data-i="${i}" style="background-image:url(${back})"></div>`).join(""));
    const turn = cd.querySelector(".sturn"), fan = [...cd.querySelectorAll(".sfan")], up = -s.height * .5;
    el.style.setProperty("--glow", `rgb(${LIGHT[c.tier].map(v => Math.round(v * 255)).join()})`);
    let tl = g.timeline();
    cue(tl, () => { snd.burst(); buzz([18, 30, 40]); fx.burst(cx(), tearY(), colours, 60, 13); fx.ring(cx(), tearY(), colours[0], s.height * .8, 10); }, 0);
    tl.to(s, { fly: 1, duration: .6, ease: "none" }, 0).to(s, { strip: 0, duration: .01 }, .6).fromTo(s, { glowA: 1.2 }, { glowA: 2.1, duration: .18 }, 0).to(s, { glowA: 1.3, duration: .5 }, .2)
      .to(s, { height: s.height * .97, duration: .08, yoyo: true, repeat: 1 }, 0).to(s, { float: 0, duration: .3 }, 0).to(".pshow .sbg", { opacity: 1, duration: .4 }, 0);
    cue(tl, () => snd.rise(c.tier), .3);
    tl.fromTo(cd, { y: s.height * .06, scale: .97 }, { y: up, duration: .95, ease: "power2.inOut" }, .32);
    tl.to(s, { y: y0 - 3.6, rz: .22, duration: .62, ease: "power2.in" }, 1.2).to(s, { glowA: 0, duration: .4 }, 1.25).to(cd, { y: 0, scale: 1, duration: .6, ease: "power2.inOut" }, 1.35);
    if (fan.length) tl.to(fan, { rotate: (i, e) => e.dataset.i * 7, x: (i, e) => e.dataset.i * 13, y: (i, e) => Math.abs(e.dataset.i) * 5, duration: .45, ease: "back.out(1.6)" }, 1.75).to(fan, { rotate: 0, x: 0, y: 0, opacity: 0, duration: .25, ease: "power2.in" }, 2.35);
    await play(tl); if (run.off) return; fan.forEach(e => e.remove()); $("shGl").classList.add("hide"); pack.stop();
    const flash = (o = 1, d = .5) => g.fromTo("#shFlash", { opacity: o }, { opacity: 0, duration: d, ease: "power2.out" });
    if (!run.skip) await (c.tier === "mythic" ? mythicShow : c.tier === "legend" ? legendShow : quickShow)({ run, r, c, el, g, fx, cd, turn, play, cue, flash, colours, cx, mid, H, W });
    if (run.off) return; (r.all ? tenResult : result)(run, r, back);
  }
  // Bronze and silver: a quick turn. Gold: three clues first.
  async function quickShow({ run, c, g, fx, cd, turn, play, cue, flash, colours, cx, mid, H }) {
    const tl = g.timeline(); let t = .05; const over = $("shOver");
    if (c.tier === "gold") {
      over.innerHTML = `<p class="pclue t-gold" id="shClue"></p>`; tl.to(cd, { scale: .001, duration: .35, ease: "back.in(1.6)" }, 0).to("#packShow .srays", { opacity: .8, duration: .5 }, 0); t = .4;
      [c.year, c.genre, c.director].filter(Boolean).forEach((v, i, all) => { cue(tl, () => { const e = $("shClue"); e.textContent = v; e.style.animation = "none"; void e.offsetWidth; e.style.animation = ""; snd.clue(i, all.length); fx.ring(cx(), mid(), colours[1], 220, 5, .6); }, t); t += 1.02; });
      cue(tl, () => { over.innerHTML = ""; }, t); tl.to(cd, { scale: 1, duration: .45, ease: "back.out(1.7)" }, t); t += .3;
    } else tl.to("#packShow .srays", { opacity: .5, duration: .4 }, 0);
    cue(tl, () => snd.flip(), t); tl.to(cd, { scale: 1.12, duration: .22, ease: "power2.out" }, t).to(turn, { rotateY: 180, duration: .55, ease: "power2.inOut" }, t).to(cd, { scale: 1, duration: .35, ease: "back.out(2)" }, t + .36);
    cue(tl, () => { run.heard = true; snd.reveal(c.tier); flash(c.tier === "gold" ? .85 : .45); fx.burst(cx(), mid(), colours, c.tier === "gold" ? 90 : 34, c.tier === "gold" ? 15 : 9); if (c.tier === "gold") fx.ring(cx(), mid(), colours[0], H() * .6, 16); }, t + .3);
    await play(tl);
  }
  // Legend: a film premiere. Curtains close on the card, searchlights find the credits, the curtains fly open.
  async function legendShow({ run, c, el, g, fx, cd, turn, play, cue, flash, colours, cx, mid, H, W }) {
    const over = $("shOver"); over.innerHTML = `<i class="sbeam b1"></i><i class="sbeam b2"></i><div class="scurt l"></div><div class="scurt r"></div><div class="spel"></div><i class="spool"></i><p class="scred" id="shCred"></p>`;
    const tl = g.timeline(), q = s => over.querySelector(s), cr = $("shCred"); let t = .75;
    g.set(".scurt.l", { xPercent: -102 }); g.set(".scurt.r", { xPercent: 102 }); g.set(".spel", { yPercent: -110 });
    cue(tl, () => snd.curtainClose(), 0); tl.to(".spel", { yPercent: 0, duration: .5, ease: "power2.out" }, 0).to([q(".l"), q(".r")], { xPercent: 0, duration: .72, ease: "power3.inOut" }, .08);
    cue(tl, () => buzz(30), .7);
    tl.fromTo(".spool", { opacity: 0, scale: .3 }, { opacity: 1, scale: 1, duration: .4, ease: "power2.out" }, .85);
    const lines = [["Tonight, a film from", c.year], ["In the world of", c.genre], ["Directed by", c.director]].filter(l => l[1]);
    lines.forEach(([a, b], i) => { cue(tl, () => { cr.innerHTML = `<small>${a}</small>${esc(String(b))}`; g.fromTo(cr, { opacity: 0, scale: 1.35 }, { opacity: 1, scale: 1, duration: .4, ease: "power3.out" }); snd.credit(i, lines.length); fx.ring(cx(), mid(), "#ffcf7a", 260, 5, .6); }, t + .3); t += 1.15; });
    t += .3; cue(tl, () => { snd.roll(1.08); g.to(cr, { opacity: 0, duration: .25 }); }, t); tl.to(".spool", { scale: .55, duration: 1, ease: "power1.in" }, t).fromTo([q(".l"), q(".r")], { x: 0 }, { x: 3, immediateRender: false, duration: .05, repeat: 19, yoyo: true }, t); t += 1.08;
    cue(tl, () => { run.heard = true; snd.fanfare(); flash(1, .8); buzz([40, 40, 90]); fx.burst(cx(), mid(), colours, 150, 20); fx.ring(cx(), mid(), "#ffd98a", H() * .8, 22, 1); el.classList.add("lit"); }, t);
    tl.set(".spool", { opacity: 0 }, t).to(".scurt.l", { xPercent: -84, duration: .85, ease: "power4.out" }, t).to(".scurt.r", { xPercent: 84, duration: .85, ease: "power4.out" }, t).to(".sbeam", { opacity: 1, duration: .3 }, t).to("#packShow .srays", { opacity: 1, duration: .5 }, t);
    tl.fromTo(cd, { scale: .5 }, { scale: 1.16, duration: .75, ease: "power3.out", immediateRender: false }, t).fromTo(turn, { rotateY: -540 }, { rotateY: 180, duration: 1.35, ease: "power3.out", immediateRender: false }, t).to(cd, { scale: 1, duration: .6, ease: "power2.inOut" }, t + .75);
    for (let i = 0; i < 11; i++) cue(tl, () => { const s = i % 4 < 2; fx.flash(s ? Math.random() * W() * .25 : W() * (.75 + Math.random() * .25), H() * (.35 + Math.random() * .5), 90 + Math.random() * 90); if (i % 2 === 0) snd.camera(s ? -.8 : .8); }, t + .25 + i * .15);
    cue(tl, () => confetti(), t + .25);
    await play(tl); if (run.skip && !run.off) { el.classList.add("lit"); g.set(".scurt.l", { xPercent: -84 }); g.set(".scurt.r", { xPercent: 84 }); g.set(".spool, .scred", { opacity: 0 }); }
  }
  // Mythic: an old film leader counts down, the film jams and burns, and the card comes through the hole.
  async function mythicShow({ run, c, el, g, fx, cd, turn, play, cue, flash, colours, cx, mid, H, W }) {
    const lead = $("shLead"), x = lead.getContext("2d"), o = { n: "3", sweep: 0, burn: 0, clue: "", t: 0 }, over = $("shOver"), dpr = Math.min(1.5, devicePixelRatio || 1);
    lead.width = W() * dpr; lead.height = H() * dpr; let live = true, tick = 0; const w = W(), h = H();
    const draw = n => { if (!live) return; requestAnimationFrame(draw); if (n - tick < 40 && !o.burn) return; tick = n; o.t = n / 1000; x.setTransform(dpr, 0, 0, dpr, 0, 0); art3d.drawLeader(x, w, h, o); };
    run.kill.push(() => { live = false; });
    cd.insertAdjacentHTML("beforebegin", `<div class="scosmos"></div>`); over.innerHTML = `<p class="smyth" aria-hidden="true">${[..."MYTHIC"].map(l => `<span>${l}</span>`).join("")}</p>`; g.set(".scosmos", { opacity: 0 }); g.set(".smyth span", { opacity: 0 });
    const tl = g.timeline(), clues = [c.year, c.genre, c.director];
    // lights out first, for a beat
    cue(tl, () => snd.blackout(), 0); tl.to(cd, { scale: 0, duration: .4, ease: "back.in(2)" }, 0).to("#packShow .srays", { opacity: 0, duration: .2 }, 0).fromTo("#shFlash", { backgroundColor: "#000", opacity: 0 }, { opacity: 1, duration: .3, immediateRender: false }, .2);
    let t = .85; cue(tl, () => { lead.classList.remove("hide"); requestAnimationFrame(draw); snd.reel(); }, t); tl.to("#shFlash", { opacity: 0, duration: .12 }, t);
    ["3", "2", "1"].forEach((n, i) => { cue(tl, () => { o.n = n; o.clue = clues[i] ? String(clues[i]) : ""; snd.count(i); buzz(20); }, t); tl.fromTo(o, { sweep: 0 }, { sweep: i === 2 ? .62 : 1, duration: 1, ease: "none", immediateRender: false }, t); t += 1; });
    // it jams, then burns through
    cue(tl, () => { snd.burn(); g.set(".scosmos", { opacity: 1 }); }, t + .12); tl.fromTo(o, { burn: 0 }, { burn: 1, duration: 1.35, ease: "power1.in" }, t + .12); t += 1.3;
    cue(tl, () => { live = false; lead.classList.add("hide"); g.set("#shFlash", { backgroundColor: "#fff" }); flash(.9, .9); run.heard = true; snd.mythic(); buzz([60, 40, 60, 40, 160]); el.classList.add("quake");
      fx.burst(cx(), mid(), colours, 130, 22); fx.burst(cx(), mid(), colours, 70, 17, "shard"); colours.forEach((k, i) => setTimeout(() => { if (!run.off) fx.ring(cx(), mid(), k, H() * (.5 + i * .12), 16, 1.1); }, i * 90)); }, t);
    tl.fromTo(cd, { scale: .02, y: -40 }, { scale: 1.2, y: 0, duration: 1.7, ease: "expo.out", immediateRender: false }, t).fromTo(turn, { rotateY: -1260, rotateX: 40, rotateZ: -24 }, { rotateY: 180, rotateX: 0, rotateZ: 0, duration: 2.2, ease: "power4.out", immediateRender: false }, t).to(cd, { scale: 1, duration: .7, ease: "power2.inOut" }, t + 1.75);
    tl.fromTo(".smyth span", { opacity: 0, scale: 3.4, y: -30 }, { opacity: 1, scale: 1, y: 0, duration: .32, stagger: .1, ease: "power3.in" }, t + .75); for (let i = 0; i < 6; i++) cue(tl, () => { snd.letter(i); buzz(14); }, t + 1.05 + i * .1);
    cue(tl, () => { snd.crown(); confetti(); }, t + 1.7); tl.to({}, { duration: .3 }, t + 2.45);
    await play(tl); live = false; lead.classList.add("hide"); g.set("#shFlash", { opacity: 0 }); if (!run.off) g.set(".scosmos, .smyth span", { opacity: 1, scale: 1, y: 0 });
  }

  // All ten cards, best first. They turn over one by one, saving the best till last
  // Selling straight from the opening. Everything packed is a First Owner copy, shiny or plain, so that's the copy that goes.
  const lowCoins = () => `<p class="pcoins low">${coinIco}<b>${num(packs.coins)}</b> coin${packs.coins === 1 ? "" : "s"}</p>`;
  async function quickPacked(l, kept) { const x = await rpc("quick_sell_cards", { p_films: l.map(x => x.card.id), p_owners: l.map(x => x.owner), p_kept: kept }); snd.buy(); gotCoins(x.coins); await loadPacks(); return x.got; }
  function listPanel(box, c, goBack, done, owner) {
    box.innerHTML = `<form class="rform" novalidate><label for="rPrice">Your price in coins <small id="rInfo">&nbsp;</small></label><div class="mrow"><input id="rPrice" type="number" inputmode="numeric" min="1" max="5000000" step="1" placeholder="100" autocomplete="off"><button class="btn primary">List it</button></div>
      <button type="button" class="btn" id="rTrades">Trades only, no price</button><button type="button" class="btn" id="rBack">Back</button></form>`;
    const f = box.firstChild, list = async price => { f.querySelectorAll("button").forEach(b => b.disabled = true); try { await rpc("market_list", { p_film: c.id, p_price: price, p_owner: owner }); snd.list(); await loadPacks(); done(price); } catch (e) { toast(isNetErr(e) ? "You lost connection. Check your market before trying again." : e.message); f.querySelectorAll("button").forEach(b => b.disabled = false); } };
    f.onsubmit = e => { e.preventDefault(); const v = Math.round(+$("rPrice").value); if (!(v >= 1 && v <= 5000000)) { toast("Pick a price from 1 to 5,000,000 coins."); $("rPrice").focus(); return; } list(v); };
    $("rTrades").onclick = () => list(null); $("rBack").onclick = () => { snd.put(); goBack(); };
    rpc("market_price", { p_film: c.id }).then(p => { if (!f.isConnected) return; $("rInfo").textContent = p.low ? `Cheapest now: ${num(p.low)}` : p.last ? `Last sold for ${num(p.last)}` : "None for sale yet"; if (p.low || p.last) $("rPrice").placeholder = p.low || p.last; }).catch(() => {});
    if (matchMedia("(hover: hover)").matches) $("rPrice").focus({ preventScroll: true });
  }
  const listedTxt = price => price ? `On the market for ${nCoins(price)}.` : "On the market for trades.";
  function tenResult(run, r, back) {
    const el = $("packShow"), g = window.gsap, res = $("shRes"), list = r.all, fresh = list.filter(x => !x.dup).length, anim = g && !calm() && back;
    el.className = `pshow done ten t-${r.card.tier}`; el.onclick = null; ["shSkip", "shGl", "shRip", "shCard", "shLead"].forEach(i => $(i).classList.add("hide")); $("shOver").innerHTML = ""; el.querySelectorAll(".scosmos").forEach(x => x.remove());
    if (g) g.set("#packShow .srays, #packShow .sbg", { opacity: .55 });
    if (run.skip || !run.heard) { snd.reveal(r.card.tier); if (r.card.tier === "legend" || r.card.tier === "mythic") confetti(); }
    const nSh = list.filter(x => x.owner < 0).length, sum = TIERS.map(([k, n]) => [list.filter(x => x.card.tier === k).length, n]).filter(x => x[0]).map(([c, n]) => `${c} ${n}`).join(", ") + (nSh ? `, ${nSh} shiny` : "");
    shown = Date.now(); res.className = "sres sten";
    res.innerHTML = `<div class="tentop"><h2>Your 10 cards</h2><p class="note" aria-live="polite">${sum}. ${fresh === 10 ? "All new" : fresh ? `${fresh} new` : "You had them all already"}.</p></div>
      <div class="tengrid">${list.map((x, i) => `<div class="tencard"><div class="tenturn">${anim ? `<span class="tenback" style="background-image:url(${back})"></span>` : ""}${cardHtml(x.card, `data-ten="${i}"`)}</div>${x.dup ? "" : `<i class="tennew">New</i>`}</div>`).join("")}</div>
      <div class="pacts" id="tenActs"></div><div id="tenCoins"></div>`;
    res.scrollTop = 0;
    // how many of each film they have now, so the right copy goes
    const have = new Map(); list.forEach(x => have.set(x.card.id, Math.max(have.get(x.card.id) || 0, x.copies))); let at = -1;
    const acts = $("tenActs"), tiles = [...res.querySelectorAll(".tencard")];
    const spares = () => { const h = new Map(have); return list.filter(x => { if (x.gone || !x.dup || x.owner < 0 || ["legend", "mythic"].includes(x.card.tier) || h.get(x.card.id) < 2) return false; h.set(x.card.id, h.get(x.card.id) - 1); return true; }); };
    const gone = (x, txt) => { x.gone = txt; have.set(x.card.id, have.get(x.card.id) - 1); const t = tiles[list.indexOf(x)]; t.classList.add("gone"); t.insertAdjacentHTML("beforeend", `<b class="tenstamp">${txt}</b>`); };
    const main = () => {
      at = -1; tiles.forEach(t => t.classList.remove("on")); const sp = spares(), worth = sp.reduce((a, x) => a + x.quick, 0);
      acts.innerHTML = `<p class="note tentip">Tap a card to list or quick sell it.</p>${packBtns(true)}${sp.length ? `<button class="btn" id="resQuick">Quick sell ${sp.length} duplicate${sp.length === 1 ? "" : "s"} for ${coinIco}${num(worth)}</button>` : ""}<button class="btn" data-home>Collection</button>`; $("tenCoins").innerHTML = lowCoins();
      if (sp.length) twice($("resQuick"), `Tap again to sell for ${coinIco}${num(worth)}`, async () => { const got = await quickPacked(sp, false); sp.forEach(x => gone(x, "Sold")); toast(`Sold for ${nCoins(got)}.`); main(); });
    };
    const one = i => {
      const x = list[i], c = x.card; at = i; tiles.forEach((t, k) => t.classList.toggle("on", k === i));
      acts.innerHTML = `<p class="tenname"><b>${esc(c.title)}</b> <span class="t-${c.tier}">${tierTxt(c.tier, x.owner < 0)}</span><small>${x.gone ? (x.gone === "Sold" ? "You've sold this one." : "It's on the market.") : x.dup ? "In your duplicates" : "In your collection"}</small></p>${x.gone ? "" : `<button class="btn primary" id="tenList">List on the market</button><button class="btn" id="tenQuick">Quick sell for ${coinIco}${num(x.quick)}</button>`}<button class="btn" data-film="${c.id}">About this film</button><button class="btn" id="tenBack">Done</button>`;
      $("tenBack").onclick = () => { snd.put(); main(); }; acts.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" }); if (x.gone) return;
      $("tenList").onclick = () => { snd.lift(); listPanel(acts, c, () => one(i), price => { gone(x, "Listed"); toast(`${c.title}: ${listedTxt(price).toLowerCase()}`); main(); }, x.owner); acts.scrollIntoView({ block: "nearest" }); };
      twice($("tenQuick"), `Tap again to sell for ${coinIco}${num(x.quick)}`, async () => { const got = await quickPacked([x], null); gone(x, "Sold"); toast(`Sold for ${nCoins(got)}.`); main(); });
    };
    main();
    if (anim) {
      const turns = [...res.querySelectorAll(".tenturn")].reverse(), tl = g.timeline(); run.kill.push(() => tl.kill());
      g.set(turns, { rotateY: 180 }); g.set(".tennew", { scale: 0 }); tl.from(".tencard", { y: 40, opacity: 0, duration: .35, stagger: .03, ease: "power2.out" }, 0);
      turns.forEach((t, i) => { const at = .5 + i * .13; tl.call(() => { if (!run.off) snd.add(); }, null, at).to(t, { rotateY: 0, duration: .4, ease: "back.out(1.4)" }, at).to(t.parentNode.querySelector(".tennew") || {}, { scale: 1, duration: .25, ease: "back.out(2.5)" }, at + .25); });
    }
    res.onclick = e => {
      if (Date.now() - shown < 450) return;
      const o = e.target.closest("[data-open]"), f = e.target.closest("[data-film]"), k = e.target.closest("[data-ten]"); if (o) { o.disabled = true; openPack(o.dataset.open); return; }
      if (k) { if (at === +k.dataset.ten) { snd.put(); main(); } else { snd.lift(); one(+k.dataset.ten); } } else if (f) openFilm(+f.dataset.film, f.querySelector("img")); else if (e.target.closest("[data-home]")) { snd.put(); endShow(); tab = "cards"; tier = null; query = ""; render(); $("packBox").scrollTop = 0; }
      e.stopPropagation();
    };
  }
  function result(run, r) {
    const c = r.card, el = $("packShow"), cd = $("shCard"), g = window.gsap;
    el.className = `pshow done t-${c.tier}${el.classList.contains("lit") ? " lit" : ""}`; el.onclick = null; $("shSkip").classList.add("hide"); $("shGl").classList.add("hide"); $("shRip").classList.add("hide");
    if (!el.style.getPropertyValue("--cw")) el.style.setProperty("--cw", `${Math.min(el.clientHeight * .3, 230)}px`);
    cd.classList.remove("hide"); cd.innerHTML = `<div class="stilt"><button type="button" class="fcard big t-${c.tier}${shCls(c)}" data-film="${c.id}" aria-label="About ${esc(c.title)}">${face(c, true)}</button></div>`;
    if (g) { g.set(cd, { y: 0, scale: 1 }); g.set("#packShow .srays, #packShow .sbg", { opacity: 1 }); }
    if (run.heard && !run.skip) snd.settle(r.dup); else snd.reveal(c.tier);
    if ((run.skip && (c.tier === "legend" || c.tier === "mythic")) || (r.owner < 0 && !calm())) confetti();
    const res = $("shRes"); shown = Date.now(); res.classList.remove("hide");
    res.innerHTML = `<div aria-live="polite"><p class="ptier t-${c.tier}">${tierTxt(c.tier, r.owner < 0)}</p><h2>${esc(c.title)}</h2><p class="note">${r.owner < 0 ? `It's a shiny one! ` : ""}${r.dup ? `You already have this one, so it's in your duplicates.` : "New card. It's in your collection."}</p></div><div class="pacts" id="resActs"></div><div id="resCoins"></div>`;
    const acts = $("resActs"), note = res.querySelector(".note");
    const main = sell => {
      acts.innerHTML = `${run.given ? `<button class="btn primary" data-again>Exchange more</button>` : packBtns(true)}${sell ? `<button class="btn" id="resList">List on market</button><button class="btn" id="resQuick">Quick sell for ${coinIco}${num(r.quick)}</button>` : ""}<button class="btn" data-home>Collection</button>`; $("resCoins").innerHTML = lowCoins(); if (!sell) return;
      $("resList").onclick = () => { snd.lift(); $("resCoins").innerHTML = ""; listPanel(acts, c, () => main(true), price => { note.textContent = listedTxt(price); main(false); }, r.owner); };
      twice($("resQuick"), `Tap again to sell for ${coinIco}${num(r.quick)}`, async () => { const got = await quickPacked([r], null); note.textContent = `Sold for ${nCoins(got)}.`; main(false); });
    };
    main(true);
    res.onclick = e => {
      if (Date.now() - shown < 450) return; // a late tap to skip mustn't press what's just appeared
      const o = e.target.closest("[data-open]"); if (o) { o.disabled = true; openPack(o.dataset.open); return; }
      if (e.target.closest("[data-again]")) { snd.lift(); endShow(); tab = "cards"; ex.exchange(run.given.tier); return; }
      if (e.target.closest("[data-home]")) { snd.put(); endShow(); tab = "cards"; tier = null; query = ""; render(); $("packBox").scrollTop = 0; }
    };
    // on a short screen with lots of buttons the card shrinks a little, so the words never sit on it
    const over = cd.offsetTop + cd.offsetHeight + 12 - res.offsetTop; if (g && over > 0) { const k = Math.max(.7, 1 - over / cd.offsetHeight); g.set(cd, { scale: k, y: -cd.offsetHeight * (1 - k) / 2 }); }
    cd.onclick = () => { if (Date.now() - shown > 450) openFilm(c.id, cd.querySelector("img")); };
    // the card leans very slightly with the pointer
    const tilt = cd.firstChild; el.onpointermove = e => { if (calm()) return; const b = tilt.getBoundingClientRect(), px = Math.max(-1, Math.min(1, (e.clientX - b.left - b.width / 2) / (b.width * .9))), py = Math.max(-1, Math.min(1, (e.clientY - b.top - b.height / 2) / (b.height * .9))); tilt.style.transform = `rotateY(${px * 5}deg) rotateX(${-py * 4}deg)`; };
    run.kill.push(() => { el.onpointermove = null; });
  }

  /* ---------- clicks ---------- */
  async function openPacks() {
    if (!navigator.onLine) { toast("Film packs need the internet."); return; }
    tab = "packs"; tier = null; query = ""; mk.view = "browse"; mk.film = null;
    if (getMe()) { await loadPacks(); if (!packs) { toast("Couldn't load your packs. Try again in a moment."); return; } if (packs.offers) tab = "offers"; else if (packs.news) { tab = "market"; mk.view = "mine"; } dup.on = false; pickd.on = false; pickd.m.clear(); }
    closeAll(); $("packOv").classList.remove("hide"); render(); $("packBox").scrollTop = 0; snd.warm();
  }
  $("packsBtn").onclick = () => { sfx.join(); openPacks(); };
  $("packOv").addEventListener("pointermove", e => { const cv = $("packCv"); if (!idle || !cv) return; const b = cv.getBoundingClientRect(); idle.s.tx = Math.max(-1, Math.min(1, (e.clientX - b.left - b.width / 2) / 220)); idle.s.ty = Math.max(-1, Math.min(1, (e.clientY - b.top - b.height / 2) / 260)); });
  $("packOv").addEventListener("click", e => {
    const t = e.target, on = s => t.closest(`[data-${s}]`), box = $("packBox"); let m;
    if (on("close")) { sfx.close(); closeAll(); }
    else if (m = on("open")) { m.disabled = true; openPack(m.dataset.open); }
    else if (t.closest(".pstage") && $("packCv")) { const b = box.querySelector("[data-open]:not(:disabled)"); if (b) b.click(); }
    else if (m = on("kind")) choose(m.dataset.kind);
    else if (m = on("tab")) { snd.tab(); tab = m.dataset.tab; if (tab === "market") mk.view = packs.news > packs.offers ? "mine" : "browse"; dup.on = false; pickd.on = false; pickd.m.clear(); render(); box.scrollTop = 0; }
    else if (m = on("goto")) { snd.lift(); if (m.dataset.goto === "sets") { tab = "sets"; render(); } else { stopIdle(); ex.exchange(); } box.scrollTop = 0; }
    else if (m = on("mview")) { snd.tab(); tab = "market"; mk.view = m.dataset.mview; render(); }
    else if (m = on("tier")) { snd.tab(); tier = m.dataset.tier || null; m.parentNode.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === m)); loadCards(0); }
    else if (m = on("dups")) { snd.tab(); dup.on = !!m.dataset.dups; pickd.on = false; pickd.m.clear(); render(); }
    else if (m = on("card")) { snd.lift(); const c = cards.get(+m.dataset.card); if (c && pickd.on) togglePick(c); else if (c) ownCard(c); }
    else if (m = on("listing")) { snd.lift(); const l = listings.get(+m.dataset.listing); if (l) listing(l); }
    else if (m = on("back")) { snd.put(); tab = m.dataset.back; render(); }
    else if (m = on("find")) { snd.tab(); tab = "market"; mk.view = "browse"; mk.film = +m.dataset.find; mk.filmName = m.dataset.name; render(); box.scrollTop = 0; }
    else if (m = on("all")) { snd.tab(); m.parentNode.classList.add("open"); m.remove(); }
    else if (on("mclear")) { snd.tab(); mk.film = null; render(); }
    else if (m = on("who")) { sfx.profile(); openProfile(m.dataset.who); }
    else if (m = on("film")) openFilm(+m.dataset.film, m.querySelector("img"));
  });
  // Escape closes the opening first, and the turning pack rests when the window is shut
  document.addEventListener("keydown", e => { if (e.key === "Escape" && show && $("filmOv").classList.contains("hide")) { e.stopImmediatePropagation(); endShow(); render(); } }, true);
  new MutationObserver(() => { if ($("packOv").classList.contains("hide")) { stopIdle(); endShow(); } }).observe($("packOv"), { attributes: true, attributeFilter: ["class"] });

  const goMarket = v => { tab = "market"; mk.view = v; mk.film = null; render(); $("packBox").scrollTop = 0; };
  // Your own card, opened from your profile. With no card it's the whole collection.
  async function openMine(c) { if (!packs) await loadPacks(); if (!packs) { toast("Couldn't load your cards. Try again in a moment."); return; } tab = "cards"; tier = null; query = ""; dup.on = false; pickd.on = false; pickd.m.clear(); closeAll(); $("packOv").classList.remove("hide"); if (c) ownCard(c); else { render(); $("packBox").scrollTop = 0; } }
  const ex = initExtras({ $, esc, rpc, toast, snd, num, nCoins, coinIco, cardHtml, thumb, TIERS, TIER_NAME, head, mtabs, flipCard, flips, packX, search, later, twice, ownTxt, ownCls, split, isNetErr, confetti, calm, loadPacks, goMarket, openMine, theirCard, openGiven: openPack, packs: () => packs });

  return { profileCards, profileShow: ex.showcase, loadPacks, renderPacksBtn, openPacks, checkFree, gotCoins, canBuy, coinIco, nCoins };
}
