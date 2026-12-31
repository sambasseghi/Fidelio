// The newer parts of the card game: film sets, card exchange, auctions and the showcase.
// packs.js hands over its helpers, so everything looks and sounds the same.
export function initExtras(X) {
  const { $, esc, rpc, toast, snd, num, nCoins, coinIco, cardHtml, thumb, TIERS, TIER_NAME, head, mtabs, flipCard, flips, packX, search, later, twice, ownTxt, ownCls, split, isNetErr, confetti, calm } = X;
  const packs = () => X.packs(), tierCls = t => `t-${t}`;
  const load = async (el, f) => { try { return await f(); } catch (e) { if (el && el.isConnected) el.innerHTML = `<p class="note">Couldn't load that. ${esc(e.message)}</p>`; return null; } };

  /* ---------- film sets ---------- */
  const st = { kind: "franchise", q: "" }; let sseq = 0;
  function renderSets() {
    $("packBox").innerHTML = `${head()}<p class="note setsay">Collect every card in a set to win coins and a badge on your profile. You get a quarter of the reward at half way, and you keep the cards.</p>
      <div class="ptabs msub" role="group" aria-label="Kind of set">${[["franchise", "Franchises"], ["director", "Directors"]].map(([k, n]) => `<button type="button" data-skind="${k}" aria-pressed="${st.kind === k}">${n}</button>`).join("")}</div>
      ${search("setQ", st.q, "Search sets")}<div class="setlist" id="setList"><p class="note">Loading…</p></div><button class="btn dmore hide" id="setMore">Show more</button>`;
    $("packBox").querySelectorAll("[data-skind]").forEach(b => b.onclick = () => { if (st.kind === b.dataset.skind) return; snd.tab(); st.kind = b.dataset.skind; st.q = ""; renderSets(); });
    $("setQ").oninput = e => later(() => { st.q = e.target.value.trim(); loadSets(0); });
    loadSets(0);
  }
  async function loadSets(from) {
    const s = ++sseq, el = $("setList"), d = await load(el, () => rpc("my_sets", { p_kind: st.kind, p_q: st.q || null, p_offset: from, p_limit: 20 })); if (!d || s !== sseq || el !== $("setList")) return;
    if (!from) el.innerHTML = "";
    el.insertAdjacentHTML("beforeend", d.sets.map(x => { const ready = (!x.half && x.have * 2 >= x.total) || (!x.full && x.have === x.total); return `<button type="button" class="setrow${x.full ? " full" : ""}" data-set="${esc(x.key)}"><span class="setn"><b>${esc(x.name)}</b><small>${x.full ? "Complete" : `${x.have} of ${x.total} cards`}</small></span><span class="setr">${ready ? `<em>Claim</em>` : x.full ? `<em class="done">✓</em>` : `${coinIco}${num(x.reward)}`}</span><i class="cbar"><i style="width:${x.have / x.total * 100}%"></i></i></button>`; }).join(""));
    if (!from && !d.sets.length) el.innerHTML = `<p class="note">No sets match that.</p>`;
    const m = $("setMore"); m.classList.toggle("hide", d.sets.length < 20); m.onclick = () => loadSets(from + 20);
    el.onclick = e => { const b = e.target.closest("[data-set]"); if (b) { snd.lift(); openSet(b.dataset.set); } };
  }
  async function openSet(key) {
    const box = $("packBox"); box.scrollTop = 0; box.innerHTML = `${packX}<button type="button" class="link pback" id="setBack">‹ Sets</button><div id="setIn"><p class="note">Loading…</p></div>`; $("setBack").onclick = () => { snd.put(); renderSets(); };
    const el = $("setIn"), d = await load(el, () => rpc("set_cards", { p_key: key })); if (!d || !el.isConnected) return;
    const have = d.cards.filter(c => c.have).length, n = d.cards.length, half = Math.floor(d.reward / 4), due = (!d.half && have * 2 >= n ? half : 0) + (!d.full && have === n ? d.reward - half : 0);
    el.innerHTML = `<h2>${esc(d.name)}</h2><p class="note">${d.full ? "You've completed this set." : `You have ${have} of ${n}.`}</p><i class="cbar setbar"><i style="width:${have / n * 100}%"></i></i>
      <ul class="setsteps"><li class="${d.half ? "done" : ""}"><span>${Math.ceil(n / 2)} cards</span><b>${coinIco}${num(half)}</b></li><li class="${d.full ? "done" : ""}"><span>All ${n} cards</span><b>${coinIco}${num(d.reward - half)} and a badge</b></li></ul>
      ${due ? `<button class="btn primary setclaim" id="setClaim">Claim ${coinIco}${num(due)}</button>` : ""}<p class="note">${d.full || have === n ? "" : "Tap a card you're missing to look for it on the market."}</p>
      <div class="pgrid">${d.cards.map(c => cardHtml(c, c.have ? `data-film="${c.id}"` : `data-find="${c.id}" data-name="${esc(c.title)}"`).replace('class="fcard', `class="${c.have ? "" : "missing "}fcard`)).join("")}</div>`;
    if ($("setClaim")) $("setClaim").onclick = async () => { $("setClaim").disabled = true; try { const r = await rpc("claim_set", { p_key: key }); snd.deal(); if (r.full && !calm()) confetti(); toast(r.full ? `${d.name} complete! You won ${nCoins(r.got)}.` : `Half way there. You won ${nCoins(r.got)}.`); await X.loadPacks(); if (el.isConnected) openSet(key); } catch (e) { toast(e.message); if ($("setClaim")) $("setClaim").disabled = false; } };
  }

  /* ---------- exchange ---------- */
  const NEXT = { bronze: "silver", silver: "gold", gold: "legend" };
  function exchange(tier = "bronze") {
    const box = $("packBox"), picks = []; let q = "", seq = 0, stock = new Map(), known = new Map(); box.scrollTop = 0;
    box.innerHTML = `${packX}<button type="button" class="link pback" data-back="cards">‹ Collection</button><h2>Exchange cards</h2><p class="note">Hand in 10 cards of one kind and get one of the next kind up.</p>
      <div class="exs" role="group" aria-label="What to exchange">${Object.entries(NEXT).map(([a, b]) => `<button type="button" data-ex="${a}" aria-pressed="${a === tier}"><span class="${tierCls(a)}">10 ${TIER_NAME[a]}</span><i aria-hidden="true">→</i><span class="${tierCls(b)}">1 ${TIER_NAME[b]}</span></button>`).join("")}</div>
      <div class="tside"><h3>You hand in <small id="exN"></small></h3><div class="mpicked" id="exIn" aria-live="polite"></div></div>
      ${search("exQ", "", `Search your ${TIER_NAME[tier]} cards`)}<div class="pgrid mpick" id="exGrid"><p class="note">Loading…</p></div>
      <div class="mfoot"><div class="mrow exgo"><button type="button" class="btn" id="exDup">Use duplicates</button><button type="button" class="btn primary" id="exGo">Exchange</button></div></div>`;
    box.querySelectorAll("[data-ex]").forEach(b => b.onclick = () => { if (b.dataset.ex !== tier) { snd.tab(); exchange(b.dataset.ex); } });
    const key = c => `${c.id}:${c.owner}`, has = k => picks.filter(c => key(c) === k).length;
    const draw = () => {
      $("exIn").innerHTML = picks.map((c, i) => `<button type="button" class="mrm" data-rm="${i}" aria-label="Take out ${esc(c.title)}" title="Take out">${thumb({ ...c, copies: 0 })}</button>`).join("") || `<p class="note">Pick 10 ${TIER_NAME[tier]} cards.</p>`;
      $("exN").textContent = `${picks.length} of 10`; $("exGrid").querySelectorAll("[data-pick]").forEach(b => b.classList.toggle("on", has(b.dataset.pick) > 0));
      const old = $("exGo"), b = old.cloneNode(); old.replaceWith(b); b.innerHTML = "Exchange"; b.disabled = picks.length !== 10;
      twice(b, "Tap again to swap", async () => { const films = picks.map(c => c.id), owners = picks.map(c => c.owner); X.openGiven({ tier, type: tier === "bronze" ? "blue" : "gold", get: () => rpc("exchange_cards", { p_tier: tier, p_films: films, p_owners: owners }) }); });
    };
    const get = async (dups, qq) => split(await rpc("my_cards", { p_tier: tier, p_offset: 0, p_limit: 120, p_q: qq || null, p_dups: dups }));
    const fill = async () => {
      const n = ++seq, g = $("exGrid"), list = await load(g, () => get(false, q)); if (!list || n !== seq || !g.isConnected) return;
      stock = new Map(list.map(c => [key(c), c.copies])); list.forEach(c => known.set(key(c), c)); g.innerHTML = list.map(c => cardHtml(c, `data-pick="${key(c)}"`)).join("") || `<p class="note">${q ? "No cards match that." : `You don't have any ${TIER_NAME[tier]} cards.`}</p>`; draw();
    };
    $("exQ").oninput = e => later(() => { q = e.target.value.trim(); fill(); });
    $("exGrid").onclick = e => { const b = e.target.closest("[data-pick]"); if (!b) return; const k = b.dataset.pick; if (picks.length >= 10) { toast("That's all 10."); return; } if (has(k) >= stock.get(k)) { toast("That's all the copies you have."); return; } picks.push(known.get(k)); snd.add(picks.length - 1); draw(); };
    $("exIn").onclick = e => { const b = e.target.closest("[data-rm]"); if (!b) return; picks.splice(+b.dataset.rm, 1); snd.remove(); draw(); };
    // spare copies only, never a shiny one or the last of a film
    $("exDup").onclick = async () => {
      let l; try { l = await rpc("my_cards", { p_tier: tier, p_offset: 0, p_limit: 120, p_q: null, p_dups: true }); } catch (e) { toast(e.message); return; } if (!$("exIn")) return;
      l.reverse().forEach(c => c.owners.slice(1).filter(o => o > 0).sort((a, b) => b - a).forEach((o, i, all) => { const x = { ...c, owner: o, owners: null }; known.set(key(x), known.get(key(x)) || x); if (picks.length < 10 && has(key(x)) < all.filter(v => v === o).length) picks.push(x); }));
      if (picks.length < 10) toast(picks.length ? "That's every duplicate you have. Pick the rest yourself." : `You don't have any ${TIER_NAME[tier]} duplicates.`); snd.add(picks.length); draw();
    };
    draw(); fill();
  }

  /* ---------- auctions ---------- */
  const au = { q: "", tier: "", sort: "ending" }; let aseq = 0, tick = 0; const live = new Map();
  const left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return s <= 0 ? "Finished" : s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h`; };
  const clock = () => { clearInterval(tick); tick = setInterval(() => { const l = document.querySelectorAll("#packBox [data-end]"); if (!l.length) { clearInterval(tick); return; } l.forEach(e => { const ms = +e.dataset.end - Date.now(); e.textContent = left(ms); e.classList.toggle("soon", ms < 3e5); }); }, 1000); };
  const keep = l => l.forEach(a => { a.end = Date.now() + a.left * 1000; live.set(a.id, a); });
  const timeHtml = a => `<span class="aleft${a.left < 300 ? " soon" : ""}" data-end="${a.end}">${left(a.left * 1000)}</span>`;
  const state = a => a.mine ? "Yours" : a.top ? "You're winning" : a.bids ? `${a.bids} bid${a.bids === 1 ? "" : "s"}` : "No bids yet";
  function renderAuctions() {
    const sel = (id, v, name, o) => `<select id="${id}" aria-label="${name}">${o.map(([k, n]) => `<option value="${k}" ${k === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
    $("packBox").innerHTML = `${head()}${mtabs()}${search("auQ", au.q, "Search auctions")}<div class="mrow msel">${sel("auTier", au.tier, "Card type", [["", "All cards"], ...TIERS])}${sel("auSort", au.sort, "Order", [["ending", "Ending soonest"], ["new", "Newest"], ["high", "Dearest"]])}</div>
      <div class="pgrid mgrid" id="auGrid"><p class="note">Loading…</p></div><button class="btn dmore hide" id="auMore">Show more</button>`;
    $("auQ").oninput = e => later(() => { au.q = e.target.value.trim(); loadAuctions(0); }); $("auTier").onchange = e => { au.tier = e.target.value; loadAuctions(0); }; $("auSort").onchange = e => { au.sort = e.target.value; loadAuctions(0); };
    loadAuctions(0);
  }
  async function loadAuctions(from) {
    const s = ++aseq, g = $("auGrid"), l = await load(g, () => rpc("auctions_browse", { p_view: "all", p_q: au.q || null, p_tier: au.tier || null, p_sort: au.sort, p_offset: from })); if (!l || s !== aseq || g !== $("auGrid")) return;
    if (!from) g.innerHTML = ""; keep(l);
    g.insertAdjacentHTML("beforeend", l.map(a => `<div class="mitem">${cardHtml({ ...a.card, sh: a.owner < 0 }, `data-auction="${a.id}"`)}<p class="mprice">${coinIco}${num(a.bid || a.start)}</p><p class="mwho">${timeHtml(a)}</p><p class="mwho${a.top ? " awin" : ""}">${state(a)}</p></div>`).join(""));
    if (!from && !l.length) g.innerHTML = `<p class="note">${au.q || au.tier ? "No auctions match that." : "No auctions running. Open a card in your collection to start one."}</p>`;
    const m = $("auMore"); m.classList.toggle("hide", l.length < 30); m.onclick = () => loadAuctions(from + 30); clock();
    g.onclick = e => { const b = e.target.closest("[data-auction]"); if (b) { e.stopPropagation(); snd.lift(); auction(live.get(+b.dataset.auction)); } };
  }
  function auction(a) {
    const box = $("packBox"), c = a.card; box.scrollTop = 0; const goBack = `<button type="button" class="link pback" id="auBack">‹ Auctions</button>`;
    box.innerHTML = `${packX}${goBack}${flipCard({ ...c, owner: a.owner })}<div class="pres"><p class="ptier ${tierCls(c.tier)}">${a.owner < 0 ? "Shiny " : ""}${TIER_NAME[c.tier]}</p><h2>${esc(c.title)}</h2><p class="note">${a.mine ? "Your auction" : `From <button type="button" class="link" data-who="${esc(a.seller)}">${esc(a.seller)}</button>`} · ${a.have ? "You have this one" : "You don't have this one"}</p><p class="mown ${ownCls(a.owner)}">${ownTxt(a.owner)}</p></div>
      <div class="abox"><div><small>${a.bid ? "Highest bid" : "Starts at"}</small><b>${coinIco}${num(a.bid || a.start)}</b></div><div><small>Time left</small><b>${timeHtml(a)}</b></div><div><small>Bids</small><b>${num(a.bids)}</b></div></div>
      ${a.mine ? (a.bids ? `<p class="note">It'll sell to the highest bidder when the time runs out.</p>` : `<div class="pacts"><button class="btn" id="auStop">Stop the auction</button></div>`) : a.top ? `<p class="note awin">You're the highest bidder. Your coins are held, and you'll get them back if someone beats you.</p>`
        : `<form class="msell" id="auBid" novalidate><label for="auAmt">Your bid <small>You have ${num(packs().coins)}</small></label><div class="mrow"><input id="auAmt" type="number" inputmode="numeric" min="${a.next}" max="5000000" step="1" value="${a.next}" autocomplete="off"><button class="btn primary" id="auGo">Bid</button></div><p class="note">At least ${nCoins(a.next)}. They're held until you win or get outbid. A bid in the last 2 minutes adds more time.</p></form>`}
      <div class="pacts"><button class="btn" data-film="${c.id}">About this film</button></div>`;
    flips({ ...c, owner: a.owner }); clock(); $("auBack").onclick = () => { snd.put(); X.goMarket("auctions"); };
    const again = async () => { const l = await load(null, () => rpc("auctions_browse", { p_id: a.id })); await X.loadPacks(); if (!box.querySelector(".abox")) return; if (l && l[0]) { keep(l); auction(l[0]); } else { toast("That auction has finished."); X.goMarket("auctions"); } };
    if ($("auStop")) twice($("auStop"), "Tap again to stop it", async () => { await rpc("auction_cancel", { p_id: a.id }); snd.home(); toast("It's back in your collection."); await X.loadPacks(); X.goMarket("auctions"); });
    if ($("auBid")) $("auBid").onsubmit = async e => {
      e.preventDefault(); const v = Math.round(+$("auAmt").value); if (!(v >= a.next)) { toast(`Bid at least ${nCoins(a.next)}.`); return; } if (v > packs().coins) { toast(`You have ${nCoins(packs().coins)}.`); return; }
      const b = $("auGo"); if (b.dataset.sure !== String(v)) { b.dataset.sure = v; b.textContent = "Tap again"; snd.arm(); setTimeout(() => { if (b.isConnected && !b.disabled) { b.dataset.sure = ""; b.textContent = "Bid"; } }, 3500); return; }
      b.disabled = true; try { await rpc("auction_bid", { p_id: a.id, p_amount: v }); snd.buy(); toast(`You're the highest bidder at ${nCoins(v)}.`); } catch (x) { toast(isNetErr(x) ? "You lost connection. Check My market before bidding again." : x.message); } again();
    };
    // what others bid shows up while you're looking
    clearInterval(auction.poll); auction.poll = setInterval(async () => {
      const here = () => box.querySelector(".abox"); if (!here()) { clearInterval(auction.poll); return; }
      if (document.visibilityState !== "visible" || (document.activeElement && document.activeElement.id === "auAmt")) return;
      const was = here(), l = await load(null, () => rpc("auctions_browse", { p_id: a.id })); if (!l || here() !== was) return;
      if (!l[0]) again(); else if (l[0].bids !== a.bids) { keep(l); auction(l[0]); }
    }, 8000);
  }
  // Starting one, from a card's page
  function auctionForm(el, c, owner, goBack) {
    el.innerHTML = `<form class="rform" novalidate><label for="asPrice">Starting price <small>Bids go up from here</small></label><input id="asPrice" type="number" inputmode="numeric" min="1" max="5000000" step="1" placeholder="50" autocomplete="off">
      <div class="asfor" role="group" aria-label="How long">${[[1, "1 hour"], [6, "6 hours"], [24, "1 day"], [72, "3 days"]].map(([h, n]) => `<button type="button" data-hrs="${h}" aria-pressed="${h === 24}">${n}</button>`).join("")}</div>
      <button class="btn primary">Start the auction</button><button type="button" class="btn" id="asBack">Back</button><p class="note">You can only stop it while nobody has bid.</p></form>`;
    let h = 24; const f = el.firstChild; f.querySelectorAll("[data-hrs]").forEach(b => b.onclick = () => { h = +b.dataset.hrs; snd.tab(); f.querySelectorAll("[data-hrs]").forEach(x => x.setAttribute("aria-pressed", x === b)); }); $("asBack").onclick = () => { snd.put(); goBack(); };
    f.onsubmit = async e => { e.preventDefault(); const v = Math.round(+$("asPrice").value); if (!(v >= 1 && v <= 5000000)) { toast("Pick a starting price from 1 to 5,000,000 coins."); return; } f.querySelectorAll("button").forEach(b => { b.disabled = true; });
      try { await rpc("auction_start", { p_film: c.id, p_owner: owner(), p_start: v, p_hours: h }); snd.list(); toast(`${c.title} is up for auction.`); await X.loadPacks(); X.goMarket("mine"); } catch (x) { toast(x.message); f.querySelectorAll("button").forEach(b => { b.disabled = false; }); } };
  }
  // The auctions part of My market
  async function myAuctions(el) {
    const l = await load(null, () => rpc("auctions_browse", { p_view: "mine" })); if (!l || !el || !el.isConnected || !l.length) return; keep(l);
    el.innerHTML = `<h3 class="dayh">Auctions <small>${l.length}</small></h3>${l.map(a => `<button type="button" class="mline aline" data-auction="${a.id}"><span class="mtop">${thumb({ ...a.card, sh: a.owner < 0 })}<span><b>${esc(a.card.title)}</b><span class="mprice">${coinIco}${num(a.bid || a.start)}</span><span class="mwho${a.top ? " awin" : ""}">${state(a)} · ${timeHtml(a)}</span></span></span></button>`).join("")}`; clock();
    el.onclick = e => { const b = e.target.closest("[data-auction]"); if (b) { e.stopPropagation(); snd.lift(); auction(live.get(+b.dataset.auction)); } };
  }
  const NEWS = { a_out: n => `${n.w} outbid you on <b>${esc(n.title)}</b>. Your coins are back.`, a_won: n => `You won <b>${esc(n.title)}</b> for ${nCoins(n.coins)}.`, a_sold: n => `${n.w} won your auction for <b>${esc(n.title)}</b> at ${nCoins(n.coins)}.`, a_none: n => `Nobody bid on <b>${esc(n.title)}</b>, so it's back with you.` };

  /* ---------- showcase, on a profile ---------- */
  async function showcase(el, who, mine) {
    if (!el) return; let d; try { d = await rpc("player_showcase", { p_username: who }); } catch (e) { return; } if (!d || !el.isConnected) return;
    const slots = mine ? 5 - d.cards.length : 0;
    el.className = "pshowcase"; el.innerHTML = `${d.cards.length || mine ? `<h3>Card showcase</h3><div class="scrow">${d.cards.map(c => cardHtml({ ...c, copies: 0 }, `data-show="${c.id}"`)).join("")}${Array.from({ length: slots }, () => `<button type="button" class="scvac" data-shadd aria-label="Add a card to your showcase"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`).join("")}</div>` : ""}
      ${d.sets.length ? `<h3 class="sch">Film sets completed <small>${d.sets.length}</small></h3><p class="scsets">${d.sets.slice(0, 12).map(s => `<span>${esc(s)}</span>`).join("")}${d.sets.length > 12 ? `<span>+${d.sets.length - 12}</span>` : ""}</p>` : ""}`;
    el.onclick = e => { const s = e.target.closest("[data-show]"); if (s) { e.stopPropagation(); snd.lift(); const c = d.cards.find(x => x.id === +s.dataset.show); mine ? X.openMine(c) : X.theirCard(who, c); } else if (e.target.closest("[data-shadd]")) { e.stopPropagation(); X.openMine(null); toast("Open a card, then press Add to showcase."); } };
  }
  return { renderSets, exchange, renderAuctions, auctionForm, myAuctions, showcase, NEWS };
}
