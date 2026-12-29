import { configured, rpc, auth } from "./client.js";

/* ---------- basics ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const local = {
  get(k, d) { try { const v = localStorage.getItem("fid_" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem("fid_" + k) : localStorage.setItem("fid_" + k, JSON.stringify(v)); } catch (e) {} },
};
const MODES = [1, 5, 15, 30];
const AVS = [["a-pop", "#ffd6dc"], ["a-clap", "#d9e4ff"], ["a-reel", "#e3dcff"], ["a-3d", "#1d2333"], ["a-tix", "#fff0c2"], ["a-cam", "#d6f2e4"]];
const COUNTRIES = ["United Kingdom", "United States", "Ireland", "Canada", "Australia", "New Zealand", "France", "Germany", "Spain", "Italy", "Netherlands", "Belgium", "Sweden", "Norway", "Denmark", "Poland", "Portugal", "India", "Brazil", "Mexico", "South Africa", "Nigeria", "Japan", "Other"];
const avHtml = (i, cls = "av") => { const a = AVS[i] || AVS[0]; return `<span class="${cls}" style="background:${a[1]}"><svg><use href="#${a[0]}"/></svg></span>`; };
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
const guessCountry = () => {
  const m = { "Europe/London": "United Kingdom", "Europe/Belfast": "United Kingdom", "Europe/Dublin": "Ireland", "Europe/Paris": "France", "Europe/Berlin": "Germany", "Europe/Madrid": "Spain", "Europe/Rome": "Italy", "Europe/Amsterdam": "Netherlands", "Europe/Brussels": "Belgium", "Europe/Stockholm": "Sweden", "Europe/Oslo": "Norway", "Europe/Copenhagen": "Denmark", "Europe/Warsaw": "Poland", "Europe/Lisbon": "Portugal", "Asia/Kolkata": "India", "Asia/Tokyo": "Japan", "Africa/Johannesburg": "South Africa", "Africa/Lagos": "Nigeria", "Pacific/Auckland": "New Zealand" };
  if (m[tz]) return m[tz];
  if (tz.startsWith("Australia/")) return "Australia";
  if (/America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal|Regina)/.test(tz)) return "Canada";
  if (/America\/(Sao_Paulo|Bahia|Fortaleza|Recife|Manaus)/.test(tz)) return "Brazil";
  if (/America\/(Mexico_City|Cancun|Monterrey|Tijuana)/.test(tz)) return "Mexico";
  if (tz.startsWith("America/")) return "United States";
  return "United Kingdom";
};
const fire = (n, d) => document.dispatchEvent(new CustomEvent(n, { detail: d }));
const toast = t => { const el = $("toast"); el.textContent = t; el.classList.remove("hide"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hide"), 3600); };
const closeAll = () => document.querySelectorAll(".ov").forEach(o => o.classList.add("hide"));
document.querySelectorAll(".ov").forEach(o => o.addEventListener("click", e => { if (e.target === o) o.classList.add("hide"); }));
document.addEventListener("keydown", e => { if (e.key === "Escape") closeAll(); });

let me = null;                 // my profile when signed in
// Player settings, saved in this browser
const SET_DEFAULTS = { music: .3, fx: .8, cd: .8, countdown: true, posters: true, facts: true, calm: false, remember: false };
const S = Object.assign({}, SET_DEFAULTS, local.get("settings", {}));
const saveSettings = () => local.set("settings", S);
if (S.calm) document.documentElement.classList.add("calm");
let mode = S.remember ? (local.get("mode", 1)) : 1, scope = "global", open = false;
if (!MODES.includes(mode)) mode = 1;
let fr = { friends: [], incoming: [], outgoing: [] };

/* ---------- header and time pills ---------- */
// Daily streak: a full length game each day keeps it going. Missing a whole day resets it to 0.
const FLAME = `<svg class="flame" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 2.5c.6 3.2 3.4 4.8 4.6 7.6 1.6 3.7-.6 8.4-4.6 8.9-4.1.5-6.9-2.8-6.3-6.4.3-1.9 1.4-3.2 2.4-4.1.1 1.6.8 2.7 1.9 3.2-.4-3.4.6-6.6 2-9.2z" fill="currentColor"/></svg>`;
/* Streak milestones: 10, 30 and 50 days, then every 100, every 250 and every full year.
   Each milestone has its own icon. Years get a laurel wreath with the year in it. The rest
   go through a set of cinema icons, and each time the set comes round again it changes colour,
   so no two milestones look the same. */
const isMilestone = n => n === 10 || n === 30 || n === 50 || (n > 0 && (n % 100 === 0 || n % 250 === 0 || n % 365 === 0));
const milestonesUpTo = n => { const out = []; for (let d = 1; d <= n; d++) if (isMilestone(d)) out.push(d); return out; };
const MS_ICONS = [
  // film reel
  `<circle cx="12" cy="12" r="9" fill="currentColor"/><g fill="#1a100a"><circle cx="12" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="12" cy="12" r="1"/></g>`,
  // clapperboard
  `<path d="M3 10h18v10H3z" fill="currentColor"/><path d="M3 5.5l16.5-2.6.8 4.4L3.6 10z" fill="currentColor"/><path d="M6.5 4.9l2.2 3.3M11 4.2l2.2 3.3M15.5 3.5l2.2 3.3" stroke="#1a100a" stroke-width="1.6"/>`,
  // ticket
  `<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" fill="currentColor"/><path d="M14 7.5v9" stroke="#1a100a" stroke-width="1.4" stroke-dasharray="1.6 1.6"/>`,
  // popcorn
  `<path d="M6 10h12l-1.6 11H7.6z" fill="currentColor"/><path d="M9 10.5 9.7 21M15 10.5 14.3 21" stroke="#1a100a" stroke-width="1.3"/><g fill="currentColor"><circle cx="8" cy="8" r="2.3"/><circle cx="12" cy="6.5" r="2.6"/><circle cx="16" cy="8" r="2.3"/></g>`,
  // star
  `<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor"/>`,
  // movie camera
  `<rect x="2.5" y="9" width="13" height="9" rx="1.5" fill="currentColor"/><path d="M15.5 12l6-3v9l-6-3z" fill="currentColor"/><circle cx="6" cy="6" r="2.6" fill="currentColor"/><circle cx="12" cy="6" r="2.6" fill="currentColor"/>`,
  // trophy
  `<path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 13h3v4h-3z" fill="currentColor"/><path d="M7.5 20h9v1.5h-9z" fill="currentColor"/><path d="M9 17h6l1 3H8z" fill="currentColor"/>`,
  // spotlight
  `<path d="M4 6l7 3-2 4-7-3z" fill="currentColor"/><path d="M10 9l11 7-3 3-9-6z" fill="currentColor" opacity=".45"/><path d="M6 13v8M3 21h6" stroke="currentColor" stroke-width="1.6"/>`,
  // megaphone
  `<path d="M3 10h4l9-5v14l-9-5H3z" fill="currentColor"/><path d="M6 14l1.5 6h2.5l-1.5-6" fill="currentColor"/><path d="M19 9.5a4 4 0 0 1 0 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  // director's chair
  `<path d="M5 4h14v6H5z" fill="currentColor"/><path d="M4 12h16v2H4z" fill="currentColor"/><path d="M6 14l-2 7M18 14l2 7M7 21l10-7M17 21L7 14" stroke="currentColor" stroke-width="1.6"/>`,
  // film strip
  `<path d="M7 2h10v20H7z" fill="currentColor"/><g fill="#1a100a"><path d="M8 3.5h1.4v1.6H8zM8 7h1.4v1.6H8zM8 10.5h1.4v1.6H8zM8 14h1.4v1.6H8zM8 17.5h1.4v1.6H8zM14.6 3.5H16v1.6h-1.4zM14.6 7H16v1.6h-1.4zM14.6 10.5H16v1.6h-1.4zM14.6 14H16v1.6h-1.4zM14.6 17.5H16v1.6h-1.4z"/><rect x="10.3" y="4" width="3.4" height="6" rx=".6"/><rect x="10.3" y="13" width="3.4" height="6" rx=".6"/></g>`,
  // projector
  `<rect x="2.5" y="11" width="13" height="7" rx="1.5" fill="currentColor"/><circle cx="6" cy="7" r="3.2" fill="currentColor"/><circle cx="12.5" cy="7.5" r="2.6" fill="currentColor"/><path d="M15.5 13l6-2.5v8l-6-2.5z" fill="currentColor" opacity=".6"/><path d="M5 18l-1.5 3.5M13 18l1.5 3.5" stroke="currentColor" stroke-width="1.6"/>`,
  // gem
  `<path d="M6 3h12l4 6-10 12L2 9z" fill="currentColor"/><path d="M2 9h20M9 3l-2 6 5 12 5-12-2-6" fill="none" stroke="#1a100a" stroke-width="1.1" opacity=".6"/>`,
  // crown
  `<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor"/><path d="M5 20.5h14" stroke="currentColor" stroke-width="1.6"/>`,
  // comet
  `<circle cx="16.5" cy="7.5" r="4" fill="currentColor"/><path d="M13.5 10.5L3 21M12 8.5L4.5 13M15.5 12L11 19.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>`,
  // medal on a ribbon
  `<path d="M7 2h4l2 6H9zM13 2h4l-2 6h-4z" fill="currentColor" opacity=".7"/><circle cx="12" cy="15" r="6" fill="currentColor"/><circle cx="12" cy="15" r="3.4" fill="none" stroke="#1a100a" stroke-width="1.2" opacity=".6"/>`,
];
const MS_COLS = ["#d68a45", "#cfd6dc", "#ffd24a", "#8fe3ff", "#ff5f7a", "#6fe08a", "#c49bff", "#ff9a3c"];
function milestoneIcon(n) {
  if (n <= 0) return null;
  if (n % 365 === 0) {
    const y = n / 365;
    return { col: "#ffd24a", year: y, svg: `<path d="M7 4c-4 3-4 12 1 15M17 4c4 3 4 12-1 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><g fill="currentColor"><ellipse cx="5.2" cy="8" rx="1.6" ry="1" transform="rotate(-50 5.2 8)"/><ellipse cx="4.6" cy="12" rx="1.6" ry="1" transform="rotate(-80 4.6 12)"/><ellipse cx="5.6" cy="16" rx="1.6" ry="1" transform="rotate(-120 5.6 16)"/><ellipse cx="18.8" cy="8" rx="1.6" ry="1" transform="rotate(50 18.8 8)"/><ellipse cx="19.4" cy="12" rx="1.6" ry="1" transform="rotate(80 19.4 12)"/><ellipse cx="18.4" cy="16" rx="1.6" ry="1" transform="rotate(120 18.4 16)"/></g><text x="12" y="15.2" text-anchor="middle" font-size="${y > 9 ? 7 : 9}" font-weight="800" font-family="Inter,sans-serif" fill="currentColor">${y}</text>` };
  }
  const list = milestonesUpTo(n).filter(d => d % 365 !== 0), i = list.indexOf(n);
  return { col: MS_COLS[Math.floor(i / MS_ICONS.length) % MS_COLS.length], svg: MS_ICONS[i % MS_ICONS.length] };
}
// the icon for a streak: the latest milestone reached, or the plain flame before the first one
function streakIcon(n) {
  let m = 0; for (let d = n; d >= 10; d--) if (isMilestone(d)) { m = d; break; }
  if (!m) return { html: FLAME, m: 0 };
  const ic = milestoneIcon(m);
  return { html: `<svg class="flame ms" viewBox="0 0 24 24" width="16" height="16" style="color:${ic.col}" aria-hidden="true">${ic.svg}</svg>`, m };
}
// The streak going up: the flame flares and the old number rolls up out of sight as the new one rolls in.
const streakRoll = (n, icon) => `<span class="sgrow"><span class="sfire">${icon.replace(/width="16" height="16"/, 'width="30" height="30"')}</span><span class="sroll"><span class="sold">${Math.max(0, n - 1)}</span><span class="snew">${n}</span></span></span>`;
// A streak that ended since the player was last here: shown once, the next time they open the site.

// Walk of Fame style star: coral terrazzo star with a brass rim
let starN = 0;
function fameStar(size, cls = "", label = "") {
  const id = "fs" + (++starN);
  return `<svg class="famestar ${cls}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><defs>
    <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".45" stop-color="#d9a441"/><stop offset="1" stop-color="#7a4f14"/></linearGradient>
    <radialGradient id="${id}p" cx=".45" cy=".35" r=".75"><stop offset="0" stop-color="#f6b3a6"/><stop offset=".6" stop-color="#d9786a"/><stop offset="1" stop-color="#a84c45"/></radialGradient></defs>
    <path d="M50 4l13.5 29.6 32.3 3.6-24 21.9 6.7 31.8L50 74.6 21.5 90.9l6.7-31.8-24-21.9 32.3-3.6z" fill="url(#${id}b)"/>
    <path d="M50 13.5l10.7 23.4 25.6 2.9-19 17.3 5.3 25.2L50 69.5 27.4 82.3l5.3-25.2-19-17.3 25.6-2.9z" fill="url(#${id}p)"/>
    <g fill="#fff" opacity=".35"><circle cx="40" cy="44" r="1.3"/><circle cx="58" cy="40" r="1"/><circle cx="62" cy="58" r="1.4"/><circle cx="45" cy="62" r="1"/><circle cx="53" cy="50" r=".9"/><circle cx="36" cy="55" r=".8"/></g>
    ${label === "" ? "" : `<text x="50" y="52" dy=".36em" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="${String(label).length > 3 ? 17 : String(label).length > 2 ? 21 : 26}" fill="#fffaf0" stroke="#5a1f18" stroke-width="3.2" stroke-linejoin="round" paint-order="stroke">${label}</text>`}
  </svg>`;
}

function checkStreakLoss() {
  if (!me) return;
  const key = `streak_seen_${me.username}`, seen = +local.get(key, 0) || 0;
  local.set(key, me.streak || 0);
  if (!(seen > 0 && !me.streak)) return;
  const ov = document.createElement("div");
  ov.className = "ov slost-ov";
  ov.innerHTML = `<div class="modal slost" role="dialog" aria-label="Streak ended"><div class="slfire">${FLAME.replace(/width="16" height="16"/, 'width="64" height="64"')}<span class="smoke"></span><span class="smoke s2"></span></div>
    <div class="slnum" aria-hidden="true">${seen}</div><h2>Your streak went out</h2><p>Your ${seen} day streak ended. Play a full game today to start a new one.</p>
    <div class="mact"><button class="btn primary" data-slok>Start a new streak</button></div></div>`;
  document.body.appendChild(ov);
  const num = ov.querySelector(".slnum");
  setTimeout(() => sfx.streakLost(), 300);
  const steps = Math.min(seen, 20), t0 = performance.now(), dur = 1200;
  const tick = now => { const k = Math.min(1, (now - t0 - 400) / dur); if (k >= 0) num.textContent = Math.round(seen * (1 - k)); if (k < 1) requestAnimationFrame(tick); else num.classList.add("zero"); };
  if (steps) requestAnimationFrame(tick);
  ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-slok]")) { sfx.home(); ov.remove(); } });
}
const streakPill = () => me && me.streak > 0
  ? `<span class="streak ${me.played_today ? "" : "risk"} ${streakIcon(me.streak).m ? "has-ms" : ""}" title="${me.played_today ? `${me.streak} day streak. You've played today.` : `${me.streak} day streak. Play a full game today to keep it.`}">${streakIcon(me.streak).html}${me.streak}</span>` : "";
const renderHdr = () => {
  $("hdr").innerHTML = (me
    ? `<div class="hrow">${me.is_admin ? `<a class="link" href="admin.html" style="display:inline-flex;align-items:center;text-decoration:none">Admin</a>` : ""}<button class="who" id="meBtn" aria-label="Your profile" style="display:flex;align-items:center;gap:8px">${avHtml(me.avatar)}<b>${esc(me.username)}</b>${streakPill()}</button><button class="link" id="out">Sign out</button></div>`
    : `<div class="hrow"><button class="link" data-si>Sign in</button><button class="btn primary" data-su>Create account</button></div>`)
    + `<div class="hrow"><button class="btn" id="frBtn">Friends${me && fr.incoming.length ? `<span class="badge">${fr.incoming.length}</span>` : ""}</button><button class="btn gear" id="setBtn" aria-label="Settings" title="Settings"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button></div>`;
  $("frBtn").onclick = openFr;
  $("setBtn").onclick = () => { spinGear(); openSettings(); };
  if (me) {
    $("meBtn").onclick = () => { sfx.profile(); openProfile(me.username); };
    $("out").onclick = async () => { await auth.signOut(); me = null; local.set("me_cache", null); refreshAll(); toast("You're signed out"); };
  }
};
const renderTimes = () => {
  $("times").innerHTML = MODES.map(m => `<button aria-pressed="${m === mode}" data-m="${m}">${m} min</button>`).join("");
  $("playSub").textContent = `${mode} minute round`;
};
$("times").onclick = e => { const b = e.target.closest("button"); if (!b) return; sfx.ticket(); mode = +b.dataset.m; if (S.remember) local.set("mode", mode); renderTimes(); loadBoard(); };

/* ---------- leaderboard ---------- */
const list = $("list");
const MED = { 1: ["gG", "--gold"], 2: ["gS", "--silver"], 3: ["gB", "--bronze"] };
let rows = [], rowsStart = 0, total = 0, meta = null, boardSeq = 0, loadingMore = false, searchQ = "";
const regionName = () => me ? me.country : guessCountry();
const boardCountry = () => scope === "region" ? regionName() : null;
const empty = t => `<div class="empty">${esc(t)}</div>`;
const row = p => {
  const m = MED[p.rank];
  const rk = m ? `<svg viewBox="0 0 24 28" style="--m:url(#${m[0]})" aria-label="Rank ${p.rank}"><use href="#medal"/><text x="12" y="21.4" text-anchor="middle" font-size="9.5" font-weight="800" font-family="Inter,sans-serif" fill="${["", "#5a3d00", "#353e48", "#4a2408"][p.rank]}">${p.rank}</text></svg>` : Number(p.rank).toLocaleString();
  const f = p.is_friend && !p.is_me;
  return `<div class="row ${m ? "r" + p.rank : ""} ${f ? "fr" : ""}" data-rank="${p.rank}" data-name="${esc(p.username)}"><span class="rk">${rk}</span>${avHtml(p.avatar)}<span class="nm"><span class="${m ? "shine" : ""}" style="${m ? `--m:var(${m[1]})` : ""}">${esc(p.username)}${p.is_me ? " (you)" : ""}</span>${p.discoverer ? `<span class="lbstar" title="Has discovered a film first" aria-label="Film discoverer">${fameStar(18)}</span>` : ""}${f ? `<span class="tag">Friend</span>` : ""}${p.country || p.is_me ? `<small>${p.country ? esc(p.country) : "Country hidden"}</small>` : ""}</span><span class="sc">${p.score}</span></div>`;
};
const renderMe = () => {
  const el = $("me");
  if (!me) { el.innerHTML = `<span class="av" style="background:var(--line)"></span><span class="nm">Guest<small>Sign up to get on the leaderboard</small></span><button class="btn primary" data-su>Sign up</button>`; return; }
  el.innerHTML = meta && meta.me
    ? `<span class="rk">${Number(meta.me.rank).toLocaleString()}</span>${avHtml(me.avatar)}<span class="nm">${esc(me.username)} (you)<small>of ${Number(total).toLocaleString()} players</small></span><span class="sc">${meta.me.score}</span>`
    : `${avHtml(me.avatar)}<span class="nm">${esc(me.username)}<small>Play a ${mode} minute round to get ranked</small></span>`;
};
const renderBoard = () => {
  $("lbHead").textContent = `${friendsOnly ? "Friends" : "Leaderboard"} · ${mode} min`;
  $("regBtn").textContent = regionName();
  list.classList.toggle("open", open);
  $("more").textContent = open ? "Show less" : "Show more";
  $("more").classList.toggle("hide", total <= 10);
  list.innerHTML = rows.length ? rows.map(row).join("") : empty("No scores here yet. Be the first.");
  renderMe();
  fire("fid:board");
};
// Friends only: the leaderboard shows just you and your friends, ranked among yourselves.
let friendsOnly = false;
function renderFriendsToggle() {
  const b = $("lbFriends"); if (!b) return;
  b.classList.toggle("hide", !me);
  if (!me && friendsOnly) friendsOnly = false;
  b.setAttribute("aria-pressed", friendsOnly);
  b.title = friendsOnly ? "Showing just you and your friends" : "Show just you and your friends";
}
async function loadBoard() {
  const seq = ++boardSeq;
  renderFriendsToggle();
  searchQ = ""; $("search").value = ""; rowsStart = 0;
  $("lbHead").textContent = `Leaderboard · ${mode} min`;
  $("regBtn").textContent = regionName();
  if (!configured) { list.innerHTML = empty("The leaderboard appears once the game is connected."); renderMe(); $("more").classList.add("hide"); return; }
  try {
    const c = boardCountry();
    const [r, m] = await Promise.all([
      rpc("leaderboard", { p_mode: mode, p_country: c, p_offset: 0, p_limit: open ? 50 : 10, p_search: null, p_friends: friendsOnly }),
      rpc("leaderboard_meta", { p_mode: mode, p_country: c, p_friends: friendsOnly }),
    ]);
    if (seq !== boardSeq) return;
    rows = r || []; meta = m; total = m ? m.total : 0;
    renderBoard();
    list.scrollTop = 0;
  } catch (e) { if (seq === boardSeq) list.innerHTML = empty(e.message); }
}
list.addEventListener("scroll", async () => {
  if (!open || searchQ || loadingMore || rowsStart + rows.length >= total) return;
  if (list.scrollTop + list.clientHeight < list.scrollHeight - 200) return;
  loadingMore = true;
  const seq = boardSeq;
  try {
    const more = await rpc("leaderboard", { p_mode: mode, p_country: boardCountry(), p_offset: rowsStart + rows.length, p_limit: 50, p_search: null, p_friends: friendsOnly });
    if (seq === boardSeq && more && more.length) { rows = rows.concat(more); list.insertAdjacentHTML("beforeend", more.map(row).join("")); }
  } catch (e) {} finally { loadingMore = false; }
});
let searchT = 0;
$("search").addEventListener("input", e => {
  clearTimeout(searchT);
  const q = e.target.value.trim();
  searchT = setTimeout(async () => {
    searchQ = q;
    if (!q) { list.classList.toggle("open", open); list.innerHTML = rows.map(row).join("") || empty("No scores here yet."); return; }
    if (!configured) return;
    try {
      const hits = await rpc("leaderboard", { p_mode: mode, p_country: boardCountry(), p_offset: 0, p_limit: 50, p_search: q, p_friends: friendsOnly });
      if (searchQ !== q) return;
      list.classList.add("open");
      list.innerHTML = hits.length ? hits.map(row).join("") : empty("No players found");
    } catch (err) { list.innerHTML = empty(err.message); }
  }, 250);
});
list.addEventListener("click", async e => {
  const r = e.target.closest(".row");
  if (!r) return;
  if (!searchQ) { openProfile(r.dataset.name); return; }
  const rank = +r.dataset.rank;
  searchQ = ""; $("search").value = ""; open = true;
  rowsStart = Math.max(0, rank - 20);
  try {
    rows = await rpc("leaderboard", { p_mode: mode, p_country: boardCountry(), p_offset: rowsStart, p_limit: 50, p_search: null, p_friends: friendsOnly });
    renderBoard();
    const el = list.querySelector(`[data-rank="${rank}"]`);
    if (el) { list.scrollTop = el.offsetTop - list.offsetTop - list.clientHeight / 2; el.classList.add("flash"); }
  } catch (err) { toast(err.message); }
});
$("more").onclick = () => { open = !open; loadBoard(); };
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  if (b.dataset.s !== scope) sfx.flap();
  scope = b.dataset.s;
  document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b));
  loadBoard();
});

/* ---------- sounds ----------
   Made in the browser with the Web Audio API, so there are no sound files to load.
   Correct answers play a soft bell that climbs a gentle scale as you get answers in a row,
   so it never sounds exactly the same twice. Wrong answers get a quiet, low bump. */
let AC = null, OUT = null, FXG = null, CDG = null, MUG = null, streak = 0, soundOn = local.get("sound", true);
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
function audio() {
  if (!soundOn) return null;
  try {
    if (!AC) {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      const lp = AC.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5200;
      OUT = AC.createGain(); OUT.gain.value = .9;
      OUT.connect(lp); lp.connect(AC.destination);
      FXG = AC.createGain(); CDG = AC.createGain(); MUG = AC.createGain(); FXG.connect(OUT); CDG.connect(OUT); MUG.connect(OUT);
      applyVolume();
    }
    if (AC.state === "suspended") AC.resume();
    return AC;
  } catch (e) { return null; }
}
// volume sliders feel more even when squared
function applyVolume() {
  if (!FXG) return;
  FXG.gain.value = S.fx * S.fx * 1.2; CDG.gain.value = S.cd * S.cd * 1.2;
  MUG.gain.setTargetAtTime(S.music * S.music * .9 * (music.duck ? .45 : 1), AC.currentTime, .2);
}
function tone(ctx, { f, f2, type = "sine", at = 0, dur, gain, attack = .004, bus }) {
  const t0 = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur * .5);
  g.gain.setValueAtTime(.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
  o.connect(g); g.connect(bus || FXG || OUT);
  o.start(t0); o.stop(t0 + dur + .03);
}
// A burst of filtered noise, for papery sounds
let NOISE = null;
function noise(ctx, { at = 0, dur, gain, freq, q = 1, type = "bandpass", sweep, bus }) {
  if (!NOISE) {
    NOISE = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = NOISE.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = ctx.currentTime + at, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = NOISE; src.playbackRate.value = .9 + Math.random() * .2;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t0);
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t0 + dur);
  g.gain.setValueAtTime(.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + .004);
  g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(bus || FXG || OUT);
  src.start(t0, Math.random() * .5); src.stop(t0 + dur + .02);
}
const sfx = {
  // Pack: foil crinkling as it shakes
  packShake() {
    const ctx = audio(); if (!ctx) return;
    for (let i = 0; i < 7; i++) noise(ctx, { at: i * .1 + Math.random() * .03, dur: .07, gain: .05 + i * .008, freq: 3500 + Math.random() * 2500, q: .8 });
    tone(ctx, { f: 80, f2: 160, dur: .8, gain: .07, type: "triangle", attack: .3 });
  },
  // Pack: the top ripping off
  packTear() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { dur: .34, gain: .2, freq: 1800, sweep: 7000, q: .7 });
    tone(ctx, { f: 90, f2: 48, at: .2, dur: .5, gain: .2 });
  },
  // Walkout: a low drum for each clue, rising a little each time
  packClue(i) {
    const ctx = audio(); if (!ctx) return;
    tone(ctx, { f: 98 * Math.pow(1.122, i * 2), f2: 60, dur: .4, gain: .2 });
    noise(ctx, { dur: .12, gain: .05, freq: 900, q: 1 });
    tone(ctx, { f: 392 * Math.pow(1.122, i * 2), at: .03, dur: .5, gain: .04, type: "triangle", attack: .02 });
  },
  // The card lands: a short chime for bronze up to a full shimmering chord for a legend.
  // Mythic adds a deep boom and a long rising shimmer
  packCard(tier) {
    const ctx = audio(); if (!ctx) return;
    const n = { bronze: 2, silver: 3, gold: 5, legend: 7, mythic: 7 }[tier] || 2;
    [392, 523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].slice(0, n).forEach((f, i) => {
      tone(ctx, { f, at: i * .07, dur: tier === "mythic" ? 2.6 : tier === "legend" ? 1.6 : tier === "gold" ? 1 : .45, gain: .075, type: "triangle", attack: .01 });
      if (n > 3) tone(ctx, { f: f * 2, at: i * .07 + .02, dur: .5, gain: .02 });
    });
    tone(ctx, { f: 130.8, f2: 98, dur: .6, gain: n > 3 ? .16 : .08 });
    if (tier === "mythic") {
      tone(ctx, { f: 65.4, f2: 41, dur: 1.8, gain: .24 }); noise(ctx, { dur: 1.2, gain: .1, freq: 500, sweep: 6000, q: .6 });
      for (let i = 0; i < 20; i++) tone(ctx, { f: 1568 * Math.pow(1.0595, i), at: .5 + i * .08, dur: .5, gain: .02 });
    }
    if (tier === "legend") for (let i = 0; i < 9; i++) tone(ctx, { f: 2093 + Math.random() * 2000, at: .55 + i * .1, dur: .3, gain: .018 });
  },
  coins() {
    const ctx = audio(); if (!ctx) return;
    [[1318.5, 0], [1760, .07]].forEach(([f, at]) => tone(ctx, { f, at, dur: .28, gain: .05, attack: .002 }));
  },
  // Ticket: a quick papery flick and a soft snap, like tearing off a cinema stub.
  ticket() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { dur: .07, gain: .16, freq: 3200, sweep: 5200, q: .8 });
    noise(ctx, { at: .035, dur: .11, gain: .1, freq: 1800, sweep: 900, q: 1.2 });
    noise(ctx, { at: .055, dur: .03, gain: .14, freq: 6000, type: "highpass", q: .5 });
  },
  correct() {
    const ctx = audio(); if (!ctx) return;
    const n = SCALE[Math.min(streak, SCALE.length - 1)] * Math.pow(2, (Math.random() * 10 - 5) / 1200);
    streak++;
    tone(ctx, { f: n * .97, f2: n, dur: .26, gain: .14 });
    tone(ctx, { f: n * 2, dur: .12, gain: .035 });
    tone(ctx, { f: n * 1.5, at: .045, dur: .22, gain: .05 });
  },
  wrong() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    tone(ctx, { f: 196, f2: 140, type: "triangle", dur: .17, gain: .09, attack: .006 });
    tone(ctx, { f: 147, f2: 110, type: "triangle", at: .07, dur: .17, gain: .06, attack: .006 });
  },
  dup() {
    const ctx = audio(); if (!ctx) return;
    tone(ctx, { f: 392, dur: .08, gain: .045 });
  },
  // Play: a soft thump and a quick, bright rising chime, like the lights going down.
  start() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    tone(ctx, { f: 110, f2: 70, dur: .22, gain: .16, attack: .005 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone(ctx, { f, at: .05 + i * .065, dur: .32, gain: .07 - i * .008 });
      tone(ctx, { f: f * 2, at: .05 + i * .065, dur: .12, gain: .015 });
    });
  },
  // End game: the Play chime played backwards, falling gently to a soft low close, like the curtain coming down.
  stop() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    [1046.5, 783.99, 659.25, 523.25].forEach((f, i) => {
      tone(ctx, { f, at: i * .07, dur: .3, gain: .045 + i * .006 });
    });
    tone(ctx, { f: 262, f2: 196, at: .28, dur: .45, gain: .06, attack: .01 });
    tone(ctx, { f: 98, f2: 65, at: .3, dur: .3, gain: .12, attack: .008 });
  },
  // Home: two warm, wooden notes that settle back down to the home note, like a lobby chime.
  home() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    [[783.99, 0], [523.25, .11]].forEach(([f, at]) => {
      tone(ctx, { f, at, dur: .38, gain: .1, type: "triangle", attack: .003 });
      tone(ctx, { f: f * 4, at, dur: .06, gain: .012, attack: .002 });
    });
    tone(ctx, { f: 261.63, at: .11, dur: .5, gain: .05, attack: .01 });
  },
  // Share: a soft whoosh sending it off, then a little sparkle of high notes.
  share() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { dur: .28, gain: .07, freq: 600, sweep: 4200, q: .7 });
    [1318.51, 1567.98, 2093].forEach((f, i) => {
      tone(ctx, { f, at: .16 + i * .055, dur: .22, gain: .045 - i * .008 });
    });
  },
  // New personal best: a short original fanfare. Three quick pickup notes, a rising run,
  // then a big warm chord with a sparkle on top.
  best() {
    streak = 0;
    const ctx = audio(); if (!ctx) return;
    const brass = (f, at, dur, gain) => {
      tone(ctx, { f, at, dur, gain, type: "triangle", attack: .012 });
      tone(ctx, { f: f * 2, at, dur: dur * .7, gain: gain * .25, type: "sine", attack: .02 });
    };
    [[392, 0], [392, .12], [392, .24]].forEach(([f, at]) => brass(f, at, .1, .08));
    [[523.25, .4], [659.25, .52], [783.99, .64]].forEach(([f, at]) => brass(f, at, .16, .09));
    [523.25, 659.25, 783.99, 1046.5].forEach(f => brass(f, .82, 1.3, .07));
    tone(ctx, { f: 130.81, f2: 128, at: .82, dur: 1.2, gain: .12, attack: .01 });
    [2093, 2637, 3136, 2637, 3520].forEach((f, i) => tone(ctx, { f, at: .9 + i * .09, dur: .25, gain: .02 }));
  },
  // The neon sign flickering: no hum, just the dry little ticks and pops of a tube cutting out.
  // The steady buzz drops out for a moment while the light is off.
  neon(big) {
    if (!AC || AC.state !== "running" || !soundOn) return;
    const len = big ? .9 : .25, n = big ? 7 : 2 + (Math.random() * 2 | 0);
    for (let i = 0; i < n; i++) {
      const at = Math.random() * len;
      noise(AC, { at, dur: .006 + Math.random() * .01, gain: .006 + Math.random() * .006, freq: 2500 + Math.random() * 3500, q: 2, type: "bandpass" });
    }
    neonHum.blink(len);
  },
  // Leaderboard switch: the quick clack of a flip board changing over, with a soft wooden knock.
  flap() {
    const ctx = audio(); if (!ctx) return;
    [0, .045, .085].forEach((at, i) => noise(ctx, { at, dur: .025, gain: .09 - i * .02, freq: 2200 - i * 300, q: 3 }));
    tone(ctx, { f: 420, f2: 300, at: .01, dur: .09, gain: .06, type: "triangle", attack: .002 });
  },
  // First discovery: a bright sparkling run up the scale, a glassy bell on top and a soft shimmer tail.
  firstFind() {
    const ctx = audio(); if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(ctx, { f, at: i * .055, dur: .22, gain: .045, attack: .004 }));
    tone(ctx, { f: 2093, at: .3, dur: .9, gain: .05, attack: .003 });
    tone(ctx, { f: 3136, at: .3, dur: .6, gain: .018, attack: .003 });
    tone(ctx, { f: 1567.98, at: .34, dur: .8, gain: .03, type: "triangle", attack: .01 });
    noise(ctx, { at: .28, dur: .7, gain: .035, freq: 7000, sweep: 9000, q: .6 });
    [2637, 3520, 2793.8, 3951].forEach((f, i) => tone(ctx, { f, at: .5 + i * .07, dur: .12, gain: .012, attack: .002 }));
  },
  // Close: a light clapperboard tap, a short wooden clack with a soft low thud under it.
  close() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { at: 0, dur: .025, gain: .22, freq: 3200, sweep: 1800, q: 2.2 });
    tone(ctx, { f: 880, f2: 600, at: 0, dur: .05, gain: .035, type: "triangle", attack: .001 });
    tone(ctx, { f: 150, f2: 110, at: .005, dur: .07, gain: .07, type: "sine", attack: .002 });
  },
  // Streak up: a flame catching with a soft whoosh, then two bright rising notes.
  streakUp() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { at: 0, dur: .35, gain: .1, freq: 500, sweep: 2600, q: .9 });
    tone(ctx, { f: 220, f2: 330, at: 0, dur: .3, gain: .04, type: "triangle", attack: .08 });
    tone(ctx, { f: 784, at: .3, dur: .18, gain: .06, attack: .005 });
    tone(ctx, { f: 1174.66, at: .42, dur: .34, gain: .06, attack: .005 });
    tone(ctx, { f: 2349.3, at: .42, dur: .2, gain: .012, attack: .005 });
  },
  // Streak lost: the flame fizzling out, then two low falling notes.
  streakLost() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { at: 0, dur: .6, gain: .1, freq: 2200, sweep: 300, q: .8 });
    tone(ctx, { f: 392, at: .45, dur: .4, gain: .05, type: "triangle", attack: .02 });
    tone(ctx, { f: 293.66, f2: 261.63, at: .8, dur: .7, gain: .05, type: "triangle", attack: .02 });
  },
  // Profile: a spotlight switching on, a heavy click then a warm rising shimmer as the light finds you.
  profile() {
    const ctx = audio(); if (!ctx) return;
    noise(ctx, { at: 0, dur: .035, gain: .2, freq: 2400, sweep: 900, q: 1.5 });
    tone(ctx, { f: 95, f2: 70, at: 0, dur: .08, gain: .08, type: "triangle", attack: .002 });
    tone(ctx, { f: 392, f2: 784, at: .06, dur: .38, gain: .035, type: "sine", attack: .05 });
    tone(ctx, { f: 587.33, f2: 1174.66, at: .1, dur: .34, gain: .02, type: "triangle", attack: .06 });
    [1568, 1975.5, 2349.3].forEach((f, i) => tone(ctx, { f, at: .26 + i * .05, dur: .16, gain: .012, attack: .004 }));
  },
  // Friends closing: the hello in reverse, a soft two note goodbye and a door gently shutting.
  friendsBye() {
    const ctx = audio(); if (!ctx) return;
    tone(ctx, { f: 830.61, at: 0, dur: .16, gain: .05, attack: .006 });
    tone(ctx, { f: 622.25, at: .1, dur: .26, gain: .05, attack: .006 });
    noise(ctx, { at: .3, dur: .07, gain: .14, freq: 420, sweep: 260, q: 2 });
    tone(ctx, { f: 140, f2: 90, at: .3, dur: .1, gain: .09, type: "triangle", attack: .002 });
  },
  // Friends: two soft knocks on a door, then a warm little two note hello.
  friends() {
    const ctx = audio(); if (!ctx) return;
    [0, .11].forEach(at => {
      noise(ctx, { at, dur: .05, gain: .16, freq: 520, sweep: 380, q: 2.5 });
      tone(ctx, { f: 180, f2: 120, at, dur: .07, gain: .08, type: "triangle", attack: .002 });
    });
    tone(ctx, { f: 659.25, at: .26, dur: .22, gain: .06, attack: .006 });
    tone(ctx, { f: 830.61, at: .36, dur: .32, gain: .06, attack: .006 });
    tone(ctx, { f: 1661.22, at: .36, dur: .2, gain: .012, attack: .006 });
  },
  // Join: a turnstile clicking round and a small bright bell, like walking into the cinema.
  join() {
    const ctx = audio(); if (!ctx) return;
    [0, .055, .11].forEach((at, i) => {
      noise(ctx, { at, dur: .02, gain: .07, freq: 3800 - i * 400, q: 6 });
      tone(ctx, { f: 1400 - i * 120, at, dur: .03, gain: .02, type: "square", attack: .001 });
    });
    tone(ctx, { f: 1567.98, at: .2, dur: .5, gain: .05, attack: .003 });
    tone(ctx, { f: 2349.32, at: .2, dur: .35, gain: .015, attack: .003 });
  },
  // Settings: a film reel spinning up and winding down. One sprocket click for every 30 degrees
  // the gear turns, so the sound speeds up and slows down exactly with the spin.
  reel(times, dur) {
    const ctx = audio(); if (!ctx) return;
    times.forEach((at, i) => noise(ctx, { at, dur: .014, gain: .05 + .03 * Math.sin(Math.PI * i / times.length), freq: 2600 + Math.random() * 600, q: 5 }));
    noise(ctx, { dur, gain: .02, freq: 500, sweep: 1400, q: .7 });
    noise(ctx, { at: dur * .5, dur: dur * .5, gain: .018, freq: 1400, sweep: 400, q: .7 });
  },
  // Running out of time: a heartbeat each second with a soft tick on top.
  // It gets a little louder and higher as time runs down, and doubles up in the last five seconds.
  pulse(left, total) {
    const ctx = audio(); if (!ctx) return;
    const k = 1 - Math.max(0, Math.min(1, (left - 1) / Math.max(1, total - 1)));
    const lift = Math.pow(2, k * 3 / 12), bus = CDG, beat = at => {
      tone(ctx, { f: 92 * lift, f2: 58 * lift, at, dur: .2, gain: .2 + k * .12, attack: .006, bus });
      tone(ctx, { f: 78 * lift, f2: 50 * lift, at: at + .17, dur: .18, gain: .12 + k * .08, attack: .006, bus });
      tone(ctx, { f: 1760 * lift, at, dur: .04, gain: .018 + k * .02, attack: .002, bus });
    };
    beat(0);
    if (left <= 5) beat(.5);
  },
};
const renderSound = () => {
  const b = $("sndBtn");
  b.setAttribute("aria-pressed", soundOn);
  b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>${soundOn ? '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>' : '<path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'}</svg>${soundOn ? "Sound on" : "Sound off"}`;
};
$("sndBtn").onclick = () => { soundOn = !soundOn; local.set("sound", soundOn); renderSound(); if (soundOn) sfx.correct(); streak = 0; };
renderSound();

/* ---------- instant film index ----------
   The browser keeps a copy of every film name so answers are recognised the moment
   they're typed. The server still checks and records each one in the background. */
const XMAP = { "ß": "ss", "æ": "ae", "ø": "o", "œ": "oe", "ł": "l", "đ": "d", "þ": "th", "ð": "d", "ı": "i" };
const fkey = t => String(t || "").toLowerCase().replace(/[ßæøœłđþðı]/g, c => XMAP[c]).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(/\b(part|pt)\b/g, " ").replace(/\biii\b/g, "3").replace(/\bii\b/g, "2")
  .replace(/\biv\b/g, "4").replace(/\btwo\b/g, "2").replace(/\bthree\b/g, "3")
  .replace(/\bfour\b/g, "4").replace(/\bfive\b/g, "5").replace(/\bsix\b/g, "6").replace(/\bseven\b/g, "7").replace(/\beight\b/g, "8").replace(/\bnine\b/g, "9")
  .replace(/\b(chapter|vol|volume|episode)\s+(?=[0-9])/g, " ").replace(/\s+/g, " ").trim().replace(/^(the|a|an) /, "").replace(/ /g, "");
let FIDX = null, FTITLE = null, FALT = null, FYEAR = null, indexLoading = null;
// Films that share a name, like Superman from 2025 and from 1978: typing the name again counts the next one.
let FVER = null;
const useIndex = c => { FVER = c.v ?? null; FTITLE = new Map(c.films); FIDX = new Map(c.keys.map(([k, id, w]) => [k, [id, w]])); FALT = new Map(c.alts || []); FYEAR = new Map(c.years || []); };
const filmsFor = key => { const e = FIDX && FIDX.get(key); if (!e) return null; const a = FALT && FALT.get(key); return a ? [e[0], ...a.filter(x => x !== e[0])] : [e[0]]; };
const filmLabel = id => (FTITLE.get(id) || "") + (FYEAR && FYEAR.has(id) ? ` ${FYEAR.get(id)}` : "");
// The film list is a few megabytes, so it's kept in IndexedDB, which has plenty of room.
const idb = (() => {
  let dbp = null;
  const open = () => dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open("fidelio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const tx = db.transaction("kv", mode), q = fn(tx.objectStore("kv"));
    tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error);
  }));
  return { get: k => run("readonly", s => s.get(k)).catch(() => null), set: (k, v) => run("readwrite", s => s.put(v, k)).catch(() => {}) };
})();
// Checks for a newer film list. Called at the start of every game, so a tab left open
// for hours never plays with an out of date list.
async function refreshIndex() {
  if (!configured || !FIDX) return;
  try {
    const v = await rpc("film_index_version");
    if (v === FVER) return;
    const n = await rpc("film_index");
    useIndex(n);
    idb.set("films", n);
  } catch (e) {}
}
function loadIndex() {
  if (!configured) return Promise.resolve();
  if (indexLoading && FIDX) { refreshIndex(); return indexLoading; }
  return indexLoading ||= (async () => {
    const use = useIndex;
    let c = await idb.get("films");
    try { localStorage.removeItem("fid_films"); } catch (e) {}
    // use the saved copy straight away so answers are instant from the first keypress
    if (c && c.keys) use(c);
    try {
      const v = await rpc("film_index_version");
      if (!c || c.v !== v) {
        c = await rpc("film_index");
        use(c);
        idb.set("films", c);
      }
    } catch (e) { if (!FIDX) indexLoading = null; }
  })();
}

/* ---------- offline games ---------- */
// Games played offline wait on the device until there's a connection, then count like any other game.
async function queueOffline(x) { const q = (await idb.get("offline")) || []; q.push(x); await idb.set("offline", q); }
let syncing = null;
function syncOffline() {
  if (!configured || !me || !navigator.onLine) return;
  return syncing ||= (async () => {
    let q = (await idb.get("offline")) || [], sent = 0;
    for (const x of q.filter(x => x.user === me.username)) {
      try {
        const res = await rpc("offline_game", { p_id: x.id, p_mode: x.mode, p_started: x.started, p_played_ms: x.played, p_ids: x.ids });
        sent++;
        // still looking at that game's end screen: show it as saved
        if (pending && pending.id === x.id && res && res.best) { pending.result = { ...pending.result, ...res, mode: x.mode, offline: false }; renderCta(); }
      } catch (e) {
        // the server turned it down for good: drop it. Anything else: keep it and try again later
        if (!/too old|not possible|Unknown round|Not your game|Not allowed/i.test(e.message || "")) break;
      }
      q = q.filter(y => y.id !== x.id); await idb.set("offline", q);
    }
    if (sent) { toast(`${sent} offline game${sent === 1 ? "" : "s"} saved to your account.`); try { me = await rpc("my_profile"); if (me) local.set("me_cache", me); renderHdr(); } catch (e) {} loadBoard(); loadPacks(); }
  })().finally(() => { syncing = null; });
}
const offPill = () => $("offPill").classList.toggle("hide", navigator.onLine);
addEventListener("online", () => { offPill(); syncOffline(); });
addEventListener("offline", offPill);

/* ---------- game ---------- */
let game = null, tick = 0, queue = Promise.resolve(), played = 0, pending = null;
const show = v => {
  ["home", "game", "end", "legal", "duel"].forEach(x => $(x).classList.toggle("hide", x !== v));
  $("homeIcon").classList.toggle("hide", v !== "end");
  $("miniLogo").classList.toggle("hide", v !== "game" && v !== "duel");
  music.set(v === "game" || (v === "duel" && room && room.phase === "play") ? "game" : "lobby"); music.setDuck(false); neonHum.sync();
  $("foot").classList.toggle("hide", v === "game" || v === "duel");
  $("hdr").classList.toggle("hide", v === "game" || v === "duel");
  fire("fid:view", v);
};
const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
// No internet: the round runs on the device, using the saved film list, and is uploaded later.
const isNetErr = e => !navigator.onLine || e instanceof TypeError || /fetch|network|load failed/i.test(e && e.message || "");
async function startOffline() {
  await loadIndex().catch(() => {});
  if (!FIDX) { toast("You need to be online once to download the film list. After that you can play offline."); return; }
  const now = Date.now();
  game = { id: crypto.randomUUID(), offline: true, started: now, mode, end: now + mode * 60000, dur: mode * 60000, over: false, count: 0, local: new Set(), order: [], pending: new Set() };
  $("gCat").classList.add("hide");
  $("filmCount").textContent = "Playing offline";
  $("chips").innerHTML = ""; hidePoster(); $("gPoster").classList.remove("slot"); $("gPoster").innerHTML = ""; $("cnt").textContent = "0"; $("fb").textContent = ""; $("fb").className = "fb";
  $("gIn").value = ""; $("gIn").disabled = false;
  show("game"); $("gIn").focus();
  clearInterval(tick); tick = setInterval(step, 250); step();
}
async function start() {
  if (!configured) { toast("The game isn't connected to its database yet."); return; }
  streak = 0; audio();
  if (!navigator.onLine) return startOffline();
  const btns = [$("playBtn"), $("again")];
  btns.forEach(b => b.disabled = true);
  try {
    const g = await rpc("start_game", { p_mode: mode });
    const offset = Date.parse(g.server_now) - Date.now();
    game = { id: g.id, mode, end: Date.parse(g.ends_at) - offset, dur: mode * 60000, over: false, count: 0, local: new Set(), pending: new Set() };
    loadIndex();
    $("gCat").classList.add("hide");
    $("filmCount").textContent = `${Number(g.films).toLocaleString()} films to find`;
    $("chips").innerHTML = ""; hidePoster(); $("gPoster").classList.remove("slot"); $("gPoster").innerHTML = ""; $("cnt").textContent = "0"; $("fb").textContent = ""; $("fb").className = "fb";
    $("gIn").value = ""; $("gIn").disabled = false;
    show("game"); $("gIn").focus();
    clearInterval(tick); tick = setInterval(step, 250); step();
  } catch (e) { if (isNetErr(e)) startOffline(); else toast(e.message); } finally { btns.forEach(b => b.disabled = false); }
}
/* ---------- daily challenge ----------
   One category a day for everyone, one 5 minute try, with its own board. New at midnight UK time. */
let daily = null, dailySeq = 0;
const DAY_KIND = { best_picture: "Best Picture winners", classic: "Films before 1970", billion: "Billion dollar films", marvel: "Marvel films", dc: "DC films",
  franchise: "Franchise films", sequels: "Sequels", foreign: "Foreign language films", bw: "Black and white films", "genre:Animation": "Animated films", "genre:Science Fiction": "Sci fi films" };
// "genre:Horror,decade:1980" reads as "1980s horror films"
const dayName = c => {
  const parts = c.split(","), era = parts.find(x => x.startsWith("decade:")), rest = parts.filter(x => x !== era);
  const kind = x => DAY_KIND[x] || `${x.split(":")[1]} films`;
  let t = rest.length === 2 && rest.includes("sequels") ? kind(rest.find(x => x !== "sequels")).replace(/ films$/, " sequels") : rest.length ? kind(rest[0]) : "films";
  return era ? `${era.slice(7)}s ${t.toLowerCase()}` : t;
};
// guests get one go too, remembered in this browser
const guestDay = () => { const d = local.get("daily", null); return !me && d && daily && d.day === daily.day ? d : null; };
const dayDone = () => daily && (daily.mine ? !daily.mine.active : !!guestDay());
const dayScore = () => daily.mine ? daily.mine.score : (guestDay() || {}).score || 0;
const untilNext = () => { const m = Math.max(1, Math.ceil((daily.endsAt - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
async function loadDaily() {
  if (!configured) return;
  const seq = ++dailySeq;
  try { const d = await rpc("daily_info"); if (seq !== dailySeq) return; daily = d; daily.endsAt = Date.now() + d.ends_in * 1000; } catch (e) { return; }
  renderDailyBtn();
}
function renderDailyBtn() {
  const b = $("dailyBtn"); if (!daily) { b.classList.add("hide"); return; }
  const n = dayScore();
  $("dailyTxt").innerHTML = `Daily challenge<small>${esc(dayName(daily.category))}${dayDone() ? ` · you got ${n}` : daily.mine ? " · still running" : ""}</small>`;
  b.classList.toggle("done", !!dayDone()); b.classList.remove("hide");
}
function renderDaily() {
  const d = daily, done = dayDone(), n = dayScore(), inTop = d.top.some(x => x.is_me);
  $("dayBox").innerHTML = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>
    <p class="dayk">Daily challenge</p><h2 class="dayt">${esc(dayName(d.category))}</h2>
    ${done
      ? `<p class="dayd">You named <b>${n}</b> film${n === 1 ? "" : "s"} today${d.mine && d.mine.rank ? `, which puts you <b>#${Number(d.mine.rank).toLocaleString()}</b> of ${Number(d.total).toLocaleString()}` : ""}. The next one starts in ${untilNext()}.</p>${!me && n ? `<button class="btn primary daygo" data-su>Create account to save it</button>` : ""}`
      : `<p class="dayd">Name as many as you can in ${d.minutes} minutes. Everyone gets the same category and one try, so make it count. It ends in ${untilNext()}.</p><button class="btn primary daygo" id="dayGo">${d.mine ? "Carry on playing" : "Start challenge"}</button>${me ? "" : `<p class="note dayn">You can play as a guest. You'll need an account to get on today's board.</p>`}`}
    <h3 class="dayh">Today's board</h3>
    <div class="daylist">${d.top.length ? d.top.map(p => `<div class="row ${MED[p.rank] ? "r" + p.rank : ""}" data-name="${esc(p.username)}"><span class="rk">${p.rank}</span>${avHtml(p.avatar)}<span class="nm"><span>${esc(p.username)}${p.is_me ? " (you)" : ""}</span></span><span class="sc">${p.score}</span></div>`).join("") : empty("Nobody has played yet. Be the first.")}
      ${d.mine && d.mine.rank && !inTop ? `<div class="row dayme" data-name="${esc(me.username)}"><span class="rk">${Number(d.mine.rank).toLocaleString()}</span>${avHtml(me.avatar)}<span class="nm"><span>${esc(me.username)} (you)</span></span><span class="sc">${d.mine.score}</span></div>` : ""}</div>
    ${d.yesterday ? `<p class="note dayy">Yesterday was ${esc(dayName(d.yesterday.category))}. ${esc(d.yesterday.username)} won with ${d.yesterday.score}.</p>` : ""}`;
}
// The day's film list, loaded when the window opens so answers are instant from the first keypress
let dayIds = null;
function loadDayIds(day) {
  if (dayIds && dayIds.day === day) return dayIds.p;
  const get = () => rpc("daily_film_ids").then(ids => new Set(ids || []));
  const x = dayIds = { day, p: get().catch(() => new Promise(r => setTimeout(r, 1500)).then(get)) };
  x.p.catch(() => { if (dayIds === x) dayIds = null; });
  return x.p;
}
async function openDaily() {
  if (!navigator.onLine) { toast("The daily challenge needs the internet."); return; }
  if (daily) { renderDaily(); closeAll(); $("dayOv").classList.remove("hide"); }
  await loadDaily();
  if (!daily) { toast("Couldn't load the daily challenge. Try again in a moment."); return; }
  if (!dayDone()) { loadDayIds(daily.day).catch(() => {}); loadIndex(); }
  renderDaily(); if ($("dayOv").classList.contains("hide")) { closeAll(); $("dayOv").classList.remove("hide"); }
}
async function startDaily() {
  const b = $("dayGo"); if (b) b.disabled = true;
  streak = 0; audio();
  try {
    const g = await rpc("start_daily"), offset = Date.parse(g.server_now) - Date.now(), dur = 5 * 60000;
    const G = game = { id: g.id, mode: 5, daily: g.day, category: g.category, cat: null, end: Date.parse(g.ends_at) - offset, dur, over: false, count: g.found.length, local: new Set(g.found.map(f => f.id)), pending: new Set() };
    if (!me) local.set("daily", { day: g.day, score: 0 });
    loadIndex();
    loadDayIds(g.day).then(ids => { G.cat = ids; }).catch(() => {});
    $("gCat").textContent = dayName(g.category); $("gCat").classList.remove("hide");
    $("filmCount").textContent = "Only films in the category count";
    $("chips").innerHTML = g.found.map(f => `<span class="chip">${esc(f.title)}</span>`).reverse().join("");
    hidePoster(); $("gPoster").classList.remove("slot"); $("gPoster").innerHTML = ""; $("cnt").textContent = G.count; $("fb").textContent = ""; $("fb").className = "fb";
    $("gIn").value = ""; $("gIn").disabled = false;
    closeAll(); show("game"); $("gIn").focus();
    clearInterval(tick); tick = setInterval(step, 250); step();
  } catch (e) { toast(isNetErr(e) ? "The daily challenge needs the internet." : e.message); await loadDaily(); if (daily) renderDaily(); }
}
$("dailyBtn").onclick = () => { sfx.join(); openDaily(); };
$("dayOv").addEventListener("click", e => {
  const t = e.target;
  if (t.closest("[data-close]")) { sfx.close(); closeAll(); }
  else if (t.closest("#dayGo")) { sfx.start(); startDaily(); }
  else if (t.closest(".row")) { sfx.profile(); openProfile(t.closest(".row").dataset.name); }
  else if (t === $("dayOv")) closeAll();
});

/* ---------- film packs ----------
   Open a pack to unlock a film card. One free a day, more for coins earned in solo rounds.
   The server picks the film and keeps the coins. This only puts on the show. */
let packs = null, packSeq = 0, packTier = null, packRun = 0, packShown = 0;
const TIERS = [["mythic", "Mythic"], ["legend", "Legend"], ["gold", "Gold"], ["silver", "Silver"], ["bronze", "Bronze"]], TIER_NAME = Object.fromEntries(TIERS);
const coinIco = `<svg class="coin" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#e9b949" stroke="#8a5d17" stroke-width="1.5"/><circle cx="12" cy="12" r="7" fill="none" stroke="#a87423" stroke-width="1.2"/><path d="M10 8.5v7l5.5-3.5z" fill="#7a4e12"/></svg>`;
const nCoins = n => `${Number(n).toLocaleString()} coin${n === 1 ? "" : "s"}`;
const packArt = () => `<div class="pack" aria-hidden="true"><div class="ptop"></div><div class="pbody"><i class="pstrip"></i><b>Fidelio</b><span>Film pack</span><i class="pstrip"></i></div></div>`;
const cardHtml = (c, big) => `<button type="button" class="fcard t-${c.tier}${big ? " big" : ""}" data-card="${c.id}" aria-label="${esc(c.title)}${c.year ? `, ${c.year}` : ""}, ${TIER_NAME[c.tier]} card">
  <span class="fcin">${c.poster ? `<img src="https://image.tmdb.org/t/p/${big ? "w500" : "w185"}${esc(c.poster)}" alt="" ${big ? "" : `loading="lazy"`}>` : ""}<span class="fcr">${c.rating != null ? Math.round(c.rating * 10) : ""}</span>${c.copies > 1 ? `<span class="fcx">×${c.copies}</span>` : ""}
  <span class="fct"><b>${esc(c.title)}</b><small>${c.year || ""}</small></span></span></button>`;
async function loadPacks() {
  const seq = ++packSeq;
  if (configured && me) { try { const d = await rpc("packs_info"); if (seq !== packSeq) return; packs = d; packs.freeAt = Date.now() + d.next_free * 1000; } catch (e) { if (!packs) return; } } else packs = null;
  renderPacksBtn();
}
function renderPacksBtn() {
  const b = $("packsBtn"); if (!configured) return;
  const free = !packs || packs.free;
  $("packsTxt").innerHTML = `Film packs<small>${free ? "Free pack ready" : nCoins(packs.coins)}</small>`;
  b.classList.toggle("ready", !!(packs && packs.free)); b.classList.remove("hide");
}
const packWait = () => { const m = Math.max(1, Math.ceil((packs.freeAt - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const packBtns = again => {
  const short = packs.price - packs.coins;
  return (packs.free ? `<button class="btn primary" data-open="free">Open free pack</button>` : "")
    + (short <= 0 ? `<button class="btn ${packs.free ? "" : "primary"}" data-open="buy">${again && !packs.free ? "Open another" : "Buy a pack"} · ${coinIco}${packs.price}</button>`
      : packs.free ? "" : `<p class="note pshort">${short} more coin${short === 1 ? "" : "s"} for the next pack. Your next free one is in ${packWait()}.</p>`);
};
const packX = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>`;
function renderPacks() {
  const box = $("packBox");
  if (!me) {
    box.innerHTML = `${packX}<h2>Film packs</h2><div class="pstage">${packArt()}</div><p class="pintro">Every pack has a film card inside. You get a free one every day, and you can earn coins for more by playing.</p><button class="btn primary daygo" data-su>Create an account to open one</button>`;
    return;
  }
  const own = packs.owned, tot = packs.totals || {}, sum = o => Object.values(o).reduce((a, b) => a + b, 0), have = sum(own);
  box.innerHTML = `${packX}<h2>Film packs</h2><p class="pcoins">${coinIco}<b>${Number(packs.coins).toLocaleString()}</b> coin${packs.coins === 1 ? "" : "s"}</p>
    <div class="pstage">${packArt()}</div><div class="pacts">${packBtns(false)}</div>
    <p class="note pearn">You earn 1 coin for every film you name in a normal round or the daily challenge. Games with friends don't earn coins.</p>
    <details class="podds"><summary>What's in a pack?</summary><p>One film. The better and better known it is, the rarer the card. The four Mythics are hand picked. A film you already have turns into coins.</p>
      <ul>${TIERS.map(([k, n]) => `<li class="t-${k}"><i></i>${n}<span>${packs.odds[k]}% chance</span></li>`).join("")}</ul></details>
    <h3 class="dayh">Your collection <small>${have.toLocaleString()} of ${sum(tot).toLocaleString()}</small></h3>
    ${have ? `<div class="ptabs" role="group" aria-label="Show cards">${[[null, "All"], ...TIERS].map(([k, n]) => `<button type="button" data-tier="${k || ""}" aria-pressed="${packTier === k}" class="${k ? `t-${k}` : ""}">${n} <small>${k ? `${own[k] || 0}/${(tot[k] || 0).toLocaleString()}` : have}</small></button>`).join("")}</div>
    <div class="pgrid" id="packGrid"></div><button class="btn dmore hide" id="packMore">Show more</button>` : `<p class="note">Nothing here yet. Open your first pack to start it.</p>`}`;
  if (have) loadCards(0);
}
async function loadCards(from) {
  const t = packTier, grid = $("packGrid"); if (!grid) return;
  let list; try { list = await rpc("my_cards", { p_tier: t, p_offset: from, p_limit: 60 }); } catch (e) { return; }
  if (t !== packTier || grid !== $("packGrid")) return;
  if (!from) grid.innerHTML = "";
  grid.insertAdjacentHTML("beforeend", list.map(c => cardHtml(c)).join(""));
  if (!from && !list.length) grid.innerHTML = `<p class="note">No ${TIER_NAME[t] || ""} cards yet.</p>`;
  const more = $("packMore"); more.classList.toggle("hide", list.length < 60); more.onclick = () => loadCards(from + 60);
}
async function openPacks() {
  if (!navigator.onLine) { toast("Film packs need the internet."); return; }
  packTier = null;
  if (me) { await loadPacks(); if (!packs) { toast("Couldn't load your packs. Try again in a moment."); return; } }
  renderPacks(); closeAll(); $("packOv").classList.remove("hide"); $("packBox").scrollTop = 0;
}
// The opening: shake, tear, a flash in the card's colour, then the card. Gold, legend and mythic
// cards get a walkout first, with clues before the film is shown. Tap to skip ahead.
async function openPack(free) {
  const box = $("packBox"), run = ++packRun, calm = S.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
  let skip = false, wake = null;
  const nap = ms => skip || calm ? Promise.resolve() : new Promise(r => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
  const gone = () => run !== packRun;
  box.querySelectorAll("[data-open]").forEach(b => b.disabled = true);
  audio();
  const ask = rpc("open_pack", { p_free: free });
  box.scrollTop = 0;
  box.innerHTML = `<div class="popen" id="popen"><div class="pstage live">${packArt()}</div><p class="note phint">Tap to skip</p></div>`;
  $("popen").onclick = () => { skip = true; if (wake) wake(); };
  if (!calm) { box.querySelector(".pack").classList.add("shake"); sfx.packShake(); }
  const t0 = Date.now();
  let r;
  try { r = await ask; } catch (e) { if (gone()) return; toast(isNetErr(e) ? "You lost connection. If a pack was used, the card will be in your collection." : e.message); await loadPacks(); if (!gone()) renderPacks(); return; }
  const c = r.card, img = new Image(); if (c.poster) img.src = "https://image.tmdb.org/t/p/w500" + c.poster;
  packs.coins = r.coins; if (free) packs.free = false; if (!r.dup) packs.owned[c.tier] = (packs.owned[c.tier] || 0) + 1;
  renderPacksBtn();
  await nap(Math.max(0, 900 - (Date.now() - t0))); if (gone()) return;
  const stage = box.querySelector(".pstage"); stage.classList.add("t-" + c.tier);
  if (!calm && !skip) { box.querySelector(".pack").classList.remove("shake"); box.querySelector(".pack").classList.add("tear"); sfx.packTear(); }
  await nap(750); if (gone()) return;
  if (["gold", "legend", "mythic"].includes(c.tier)) {
    const clues = [c.tier === "mythic" && "Mythic", c.year, c.genre, c.director].filter(Boolean);
    for (let i = 0; i < clues.length && !skip && !calm; i++) { stage.innerHTML = `<i class="prays"></i><p class="pclue">${esc(String(clues[i]))}</p>`; sfx.packClue(i); await nap(1050); if (gone()) return; }
  }
  if (c.poster && !img.complete) await Promise.race([new Promise(res => { img.onload = img.onerror = res; }), new Promise(res => setTimeout(res, 1500))]);
  if (gone()) return;
  box.innerHTML = `${packX}<div class="pstage done t-${c.tier}"><i class="prays"></i>${cardHtml(c, true)}</div>
    <div class="pres" aria-live="polite"><p class="ptier t-${c.tier}">${TIER_NAME[c.tier]}</p><h2>${esc(c.title)}</h2><p class="note">${r.dup ? `You already had this one, so you get ${nCoins(r.back)} back.` : "New card. It's in your collection."}</p></div>
    <div class="pacts">${packBtns(true)}<button class="btn" data-packhome>See collection</button></div><p class="pcoins low">${coinIco}<b>${Number(packs.coins).toLocaleString()}</b> coin${packs.coins === 1 ? "" : "s"}</p>`;
  packShown = Date.now();
  sfx.packCard(c.tier); if (c.tier === "legend" || c.tier === "mythic") confetti();
  if (r.dup) setTimeout(() => { if (!gone()) sfx.coins(); }, 700);
}
$("packsBtn").onclick = () => { sfx.join(); openPacks(); };
$("packOv").addEventListener("click", async e => {
  const t = e.target, o = t.closest("[data-open]"), tb = t.closest("[data-tier]"), c = t.closest("[data-card]");
  if (Date.now() - packShown < 450) return; // a late tap to skip mustn't press what's just appeared
  if (t.closest("[data-close]")) { packRun++; sfx.close(); closeAll(); }
  else if (o) openPack(o.dataset.open === "free");
  else if (tb) { sfx.flap(); packTier = tb.dataset.tier || null; tb.parentNode.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === tb)); loadCards(0); }
  else if (c) openFilm(+c.dataset.card, c.querySelector("img"));
  else if (t.closest("[data-packhome]")) { sfx.flap(); renderPacks(); $("packBox").scrollTop = 0; }
  else if (t === $("packOv") && !$("popen")) { packRun++; closeAll(); }
});

// When the countdown warning starts, in seconds, for each round length
const WARN = { 1: 10, 5: 30, 15: 30, 30: 30 };
function step() {
  if (!game) return;
  const left = game.end - Date.now(), warn = WARN[game.mode] || 10, secs = Math.ceil(left / 1000);
  $("timer").textContent = fmt(left);
  const low = S.countdown && left > 0 && secs <= warn;
  $("timer").classList.toggle("low", low);
  music.setDuck(low);
  if (low && secs !== game.beat) { game.beat = secs; sfx.pulse(secs, warn); }
  $("bar").style.width = Math.max(0, left / game.dur * 100) + "%";
  if (left <= 0) finish(true);
}
// Poster of the latest correct answer, shown under the box until the next answer comes in.
const posterCache = new Map();
let posterTurn = 0;
function hidePoster() { posterTurn++; const el = $("gPoster"); if (el) el.classList.remove("on"); }
async function showPoster(title, id) {
  const turn = ++posterTurn, el = $("gPoster");
  if (!el) return;
  if (!S.posters) { el.classList.remove("on", "slot"); return; }
  el.classList.remove("on");
  if (id == null && FIDX) { const e = FIDX.get(fkey(title)); if (e) id = e[0]; }
  if (id == null) return;
  let path = posterCache.get(id);
  if (path === undefined) { try { path = await rpc("film_poster", { p_id: id }); } catch (e) { path = null; } posterCache.set(id, path); }
  if (!path || turn !== posterTurn) return;
  const img = new Image();
  img.onload = () => {
    if (turn !== posterTurn) return;
    el.innerHTML = ""; img.alt = `Poster for ${title}`; el.appendChild(img);
    el.classList.add("slot"); requestAnimationFrame(() => el.classList.add("on"));
  };
  img.src = "https://image.tmdb.org/t/p/w185" + path;
}
function showResult(v, r, g, id) {
  const fb = $("fb");
  if (r.status === "ok") {
    fb.textContent = fkey(v) === fkey(r.base || r.title) ? `✓ ${r.title}` : `✓ Counted as ${r.title}`;
    fb.className = "fb ok";
    sfx.correct();
    const c = document.createElement("span"); c.className = "chip"; c.textContent = r.title; $("chips").prepend(c);
    setTimeout(() => fire("fid:correct"), 0);
    showPoster(r.title, id);
  } else if (r.status === "dup") { fb.textContent = `Already got ${r.title}`; fb.className = "fb dup"; sfx.dup(); hidePoster(); }
  else if (r.status === "none") { fb.textContent = `"${v.trim()}" isn't on our film list`; fb.className = "fb no"; sfx.wrong(); hidePoster(); }
  else if (r.status === "notcat") { fb.textContent = `${r.title} isn't in today's category`; fb.className = "fb no"; sfx.wrong(); hidePoster(); }
  else if (r.status === "over") { finish(true); }
  if (typeof r.count === "number" && r.count >= g.count) { g.count = r.count; $("cnt").textContent = r.count; }
}
async function guess(v, g) {
  if (g.over) return;
  try {
    const r = await rpc("submit_guess", { p_game: g.id, p_guess: v });
    if ((r.status === "ok" || r.status === "dup") && FIDX) {
      const ids = filmsFor(fkey(r.title));
      if (ids) {
        const id = ids.find(x => FTITLE.get(x) === r.title && (!FYEAR.has(x) || FYEAR.get(x) === r.year)) || ids[0];
        g.local.add(id); r.base = r.title; r.title = filmLabel(id) || r.title;
      }
    }
    if (r.status === "dup" && !$("gIn").value) $("gIn").value = v;
    showResult(v, r, g);
  }
  catch (e) { $("fb").textContent = e.message; $("fb").className = "fb no"; }
}
// Correct answers count as soon as they're typed, without pressing Enter.
// If a longer title starts the same way, like Alien and Aliens, it waits for a short pause.
let autoT = 0;
async function autoCheck(v, force) {
  const g = game;
  if (!g || g.over || $("gIn").value !== v) return;
  let r;
  try { r = await rpc("auto_guess", { p_game: g.id, p_guess: v, p_force: force }); } catch (e) { return; }
  if (g.over) return;
  if (r.status === "wait") {
    if ($("gIn").value === v) { clearTimeout(autoT); autoT = setTimeout(() => autoCheck(v, true), 450); }
    return;
  }
  if (r.status === "ok") {
    if ($("gIn").value === v) $("gIn").value = "";
    showResult(v, r, g);
  } else if (r.status === "over") finish(true);
}
function accept(v, id, g) {
  if (g.over) return;
  $("gIn").value = "";
  const title = filmLabel(id) || v.trim(), base = FTITLE.get(id) || title;
  if (g.local.has(id)) { showResult(v, { status: "dup", title }, g); return; }
  g.local.add(id);
  g.count++;
  if (g.order) g.order.push(id);
  showResult(v, { status: "ok", title, base, count: g.count }, g, id);
  if (g.offline) return;
  const chip = $("chips").firstElementChild;
  const undo = () => { g.local.delete(id); g.count = Math.max(0, g.count - 1); if (chip) chip.remove(); $("cnt").textContent = g.count; };
  // Send it to the server, trying again if the connection drops. The count on screen
  // always ends up matching what the server saved.
  const send = async () => {
    for (let i = 0; i < 4; i++) {
      try { return await rpc("auto_guess", { p_game: g.id, p_guess: v, p_force: true, p_film: id }); }
      catch (e) { await new Promise(r => setTimeout(r, 400 * (i + 1))); }
    }
    return null;
  };
  const p = send().then(r => {
    if (!r) return;
    if (r.status === "over") { undo(); finish(true); return; }
    if (r.status !== "ok" && chip) { chip.classList.add("nc"); chip.title = "This one didn't count"; g.local.delete(id); }
    if (r.status !== "ok") { g.count = Math.max(0, g.count - 1); $("cnt").textContent = g.count; }
  }).finally(() => g.pending.delete(p));
  g.pending.add(p);
}
$("gIn").addEventListener("input", () => {
  clearTimeout(autoT);
  const v = $("gIn").value, g = game;
  if (!v.trim() || !g || g.over) return;
  if (!FIDX) { autoT = setTimeout(() => autoCheck(v, false), 150); return; }
  const e = FIDX.get(fkey(v));
  if (!e) return;
  const wait = e[1], id = filmsFor(fkey(v)).find(x => !g.local.has(x) && (!g.category || (g.cat && g.cat.has(x)))); // not in the day's category: Enter still checks it
  // already got every film with this name, so they're probably typing a sequel: leave the box alone
  if (id == null) return;
  // a well known longer title starts the same way, like Alien and Aliens, so give them a moment
  if (wait) autoT = setTimeout(() => { if ($("gIn").value === v && !g.local.has(id)) accept(v, id, g); }, 450);
  else accept(v, id, g);
});
$("gForm").onsubmit = e => {
  e.preventDefault();
  clearTimeout(autoT);
  const v = $("gIn").value;
  if (!v.trim() || !game || game.over) return;
  const g = game;
  // already found: say so, but leave what they typed in the box
  let known = FIDX && filmsFor(fkey(v));
  if (known && g.category) known = g.cat ? known.filter(x => g.cat.has(x)) : null;
  if (known && known.length && known.every(x => g.local.has(x))) { showResult(v, { status: "dup", title: FTITLE.get(known[0]) || v.trim() }, g); return; }
  if (g.offline) {
    const id = known && known.find(x => !g.local.has(x));
    if (id != null) { accept(v, id, g); return; }
    showResult(v, { status: "none" }, g);
    $("fb").textContent = `"${v.trim()}" isn't on our film list. Offline, only exact titles count.`;
    return;
  }
  $("gIn").value = "";
  queue = queue.then(() => guess(v, g));
};
async function finish(timeUp) {
  if (!game || game.over) return;
  const g = game; g.over = true;
  clearInterval(tick);
  $("gIn").disabled = true;
  played += Math.min(g.dur, g.dur - Math.max(0, g.end - Date.now()));
  await Promise.race([Promise.allSettled([...g.pending]), new Promise(res => setTimeout(res, 3000))]);
  await queue;
  let r;
  if (g.offline) {
    const playedMs = Math.min(g.dur, Date.now() - g.started);
    r = { score: g.count, mode: g.mode, films: g.order.map(id => FTITLE.get(id)).filter(Boolean), saved: false, offline: true };
    if (me) await queueOffline({ id: g.id, mode: g.mode, started: new Date(g.started).toISOString(), played: playedMs, ids: g.order, user: me.username });
  } else {
    try { r = await rpc("finish_game", { p_game: g.id }); }
    catch (e) { r = { score: g.count, mode: g.mode, films: [], saved: false, error: e.message }; }
  }
  pending = { id: g.id, mode: g.mode, score: r.score, result: r };
  $("endLbl").textContent = g.daily ? "Daily challenge" : timeUp ? "Time's up" : "Game over";
  $("again").textContent = g.daily ? "Play a normal round" : "Play again";
  if (g.daily) { if (!me) local.set("daily", { day: g.daily, score: r.score }); loadDaily(); }
  $("endScore").textContent = r.score;
  $("endSub").textContent = `film${r.score === 1 ? "" : "s"} in ${g.mode} minute${g.mode > 1 ? "s" : ""}${g.daily ? ` · ${dayName(g.category)}` : ""}`;
  showFact();
  $("endChips").innerHTML = r.films && r.films.length ? r.films.map(t => `<span class="chip">${esc(t)}</span>`).join("") : `<span class="note">No films this time.</span>`;
  showNewFilms(g, r);
  if (!g.offline) showFirstFinds(g, r); else $("endFirst").classList.add("hide");
  if (g.offline && me) syncOffline();
  $("breakCard").classList.toggle("hide", played < 45 * 60000);
  if (!me && !g.offline && r.score > 0) local.set("pending", { id: g.id, at: Date.now() });
  // new personal best: the server knows for accounts, guests are tracked in this browser
  let pb = !!r.new_best, oldBest = r.prev_best;
  if (!g.daily && !r.saved && !(r.offline && me) && r.score > 0) {
    const key = "best_" + g.mode, prev = local.get(key, null);
    if (prev === null || r.score > prev) local.set(key, r.score);
    pb = prev !== null && r.score > prev; oldBest = prev;
  }
  $("endPb").classList.toggle("hide", !pb);
  if (pb) $("endPb").innerHTML = `<b>New personal best!</b> Your old best was ${oldBest}.`;
  // daily streak
  const se = $("endStreak");
  if (r.saved && typeof r.streak === "number") {
    if (me) { me.streak = r.streak; me.best_streak = r.best_streak; if (r.full) me.played_today = true; renderHdr(); local.set(`streak_seen_${me.username}`, r.streak); }
    const si = streakIcon(r.streak), hit = r.streak_up && isMilestone(r.streak);
    se.innerHTML = hit
      ? `<span class="msbig">${si.html.replace('width="16" height="16"', 'width="34" height="34"')}</span><b>${r.streak % 365 === 0 ? `${r.streak / 365} year streak!` : `${r.streak} day milestone!`}</b> You've unlocked a new streak icon.`
      : r.streak_up
      ? `${si.html}<b>${r.streak} day streak!</b> ${r.streak === 1 ? "Come back tomorrow to make it 2." : r.streak >= r.best_streak && r.streak > 1 ? "Your best yet." : "See you tomorrow."}`
      : r.full ? `${si.html}${r.streak} day streak. Today's already counted.`
      : `${si.html}Games ended early don't count towards your streak.${r.streak ? ` You're on ${r.streak} day${r.streak === 1 ? "" : "s"}.` : ""}`;
    if (r.streak_up && !hit) { const old = se.querySelector(".flame"); if (old) old.remove(); se.insertAdjacentHTML("afterbegin", streakRoll(r.streak, si.html)); }
    se.classList.remove("hide"); se.classList.toggle("up", !!r.streak_up); se.classList.toggle("ms", hit);
    if (r.streak_up) {
      setTimeout(() => sfx.streakUp(), 350);
      const pill = document.querySelector("#hdr .streak"); if (pill) { pill.classList.remove("bump"); void pill.offsetWidth; pill.classList.add("bump"); }
    }
    if (hit && !pb) setTimeout(() => { sfx.best(); confetti(); }, 450);
  } else se.classList.add("hide");
  // coins earned for film packs
  const ec = $("endCoins"), paid = r.saved && r.score > 0 && typeof r.coins === "number";
  ec.classList.toggle("hide", !paid);
  if (paid) {
    if (packs) packs.coins = r.coins; renderPacksBtn();
    ec.innerHTML = `${coinIco}<span><b>+${nCoins(r.score)}</b> · ${Number(r.coins).toLocaleString()} in total</span>${!packs || r.coins >= packs.price ? `<button type="button" class="link" data-packs>Open a pack</button>` : ""}`;
  }
  renderCta();
  show("end");
  fire("fid:end", r.score);
  if (pb) setTimeout(() => { sfx.best(); confetti(); }, 450);
}
// Films the player had never named before. Accounts are checked against every past game,
// guests against the films this browser has seen them name.
async function showNewFilms(g, r) {
  if (!r.films || !r.films.length) return;
  let titles = null, first = false;
  if (me && r.saved) {
    try { const n = await rpc("game_new_films", { p_game: g.id }); if (n) { first = n.first; titles = n.films.map(f => f.title); } } catch (e) { return; }
  } else {
    const seen = new Set(local.get("seen_films", [])), ids = [...g.local];
    first = !seen.size;
    titles = ids.filter(id => !seen.has(id)).map(id => FTITLE.get(id)).filter(Boolean);
    ids.forEach(id => seen.add(id)); local.set("seen_films", [...seen].slice(-5000));
  }
  if (!titles || !titles.length || first || pending.id !== g.id) return;
  const set = new Set(titles.map(t => t.toLowerCase()));
  document.querySelectorAll("#endChips .chip").forEach(c => { if (set.has(c.textContent.toLowerCase())) { c.classList.add("new"); c.title = "First time you've named this film"; } });
}
// Films nobody had ever named before this game: the player discovered them first.
async function showFirstFinds(g, r) {
  const el = $("endFirst"); el.classList.add("hide");
  if (!r.films || !r.films.length) return;
  let list;
  try { list = await rpc("game_first_finds", { p_game: g.id }); } catch (e) { return; }
  if (!list || !list.length || pending.id !== g.id) return;
  const titles = list.map(f => f.title), set = new Set(titles.map(t => t.toLowerCase()));
  document.querySelectorAll("#endChips .chip").forEach(c => { if (set.has(c.textContent.toLowerCase())) { c.classList.add("first"); c.title = "Nobody had named this film before you"; } });
  const n = titles.length, show = titles.slice(0, 3).map(t => `<b>${esc(t)}</b>`);
  const names = n === 1 ? show[0] : n <= 3 ? `${show.slice(0, -1).join(", ")} and ${show[show.length - 1]}` : `${show.join(", ")} and ${n - 3} more`;
  el.innerHTML = `<span class="ffburst" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i style="--a:${i * 36}deg"></i>`).join("")}<span class="ffstar">★</span></span>
    <span class="fftext"><small>First discovery</small>You're the first person ever to name ${names}!</span>`;
  setTimeout(() => {
    if (pending.id !== g.id) return;
    el.classList.remove("hide"); el.classList.remove("go"); void el.offsetWidth; el.classList.add("go");
    sfx.firstFind();
  }, 1100);
}
// Confetti from both sides of the screen in cinema colours. Skipped when animations are reduced.
function confetti() {
  if (S.calm || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("canvas"), x = c.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
  c.className = "confetti"; document.body.appendChild(c);
  const W = innerWidth, H = innerHeight; c.width = W * dpr; c.height = H * dpr; x.scale(dpr, dpr);
  const cols = ["#ffd98a", "#f2b84b", "#c8202e", "#f1e2bf", "#ff5634", "#c9a25a"], bits = [];
  for (let i = 0; i < 160; i++) {
    const left = i % 2 === 0, a = (left ? -60 : -120) * Math.PI / 180 + (Math.random() - .5) * .9, v = 9 + Math.random() * 9;
    bits.push({ x: left ? -10 : W + 10, y: H * .75, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3,
      w: 6 + Math.random() * 6, h: 3 + Math.random() * 5, c: cols[i % cols.length], t: Math.random() * 10 });
  }
  const t0 = performance.now();
  (function frame(now) {
    const age = now - t0; x.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += .28; b.vx *= .985; b.vy *= .985; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.t += .15;
      x.save(); x.globalAlpha = Math.max(0, 1 - Math.max(0, age - 2600) / 900);
      x.translate(b.x, b.y); x.rotate(b.r); x.scale(1, Math.cos(b.t));
      x.fillStyle = b.c; x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); x.restore();
    }
    if (age < 3500) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
function showFact() {
  const all = window.FID_FACTS || [], el = $("endFact");
  if (!el) return;
  if (!S.facts || !all.length) { el.innerHTML = ""; return; }
  let seen = local.get("facts", []);
  if (!Array.isArray(seen)) seen = [];
  let pool = all.map((_, i) => i).filter(i => !seen.includes(i));
  if (!pool.length) { seen = []; pool = all.map((_, i) => i); }
  const i = pool[Math.floor(Math.random() * pool.length)];
  local.set("facts", [...seen, i].slice(-Math.floor(all.length * .8)));
  el.innerHTML = `<b>Did you know?</b> ${esc(all[i])}`;
}
/* The steady electric buzz of the neon sign. Quiet, only on the homepage. */
const neonHum = (() => {
  let g = null, nodes = [];
  const LEVEL = .0065; // how loud the buzz sits
  function on() {
    if (g || !AC || AC.state !== "running" || !soundOn) return;
    g = AC.createGain(); g.gain.value = 0; g.connect(FXG);
    const lp = AC.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600; lp.connect(g);
    [[100, "sawtooth", .5], [200, "sine", .35], [300, "sine", .12]].forEach(([f, type, v]) => {
      const o = AC.createOscillator(), og = AC.createGain(); o.type = type; o.frequency.value = f; og.gain.value = v;
      o.connect(og); og.connect(lp); o.start(); nodes.push(o);
    });
    // a slow, slight wobble so it sounds alive rather than like a test tone
    const lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = .23; lg.gain.value = LEVEL * .35;
    lfo.connect(lg); lg.connect(g.gain); lfo.start(); nodes.push(lfo);
    g.gain.setTargetAtTime(LEVEL, AC.currentTime, .8);
  }
  function off() {
    if (!g) return;
    const old = g, olds = nodes; g = null; nodes = [];
    old.gain.setTargetAtTime(0, AC.currentTime, .2);
    setTimeout(() => { olds.forEach(o => { try { o.stop(); } catch (e) {} }); old.disconnect(); }, 1200);
  }
  return {
    sync() { (!$("home").classList.contains("hide") && soundOn && !document.hidden) ? on() : off(); },
    // the buzz cuts in and out with the light
    blink(len) {
      if (!g) return;
      const t0 = AC.currentTime, steps = Math.max(2, Math.round(len / .06));
      for (let i = 0; i < steps; i++) g.gain.setTargetAtTime(i % 2 ? LEVEL : LEVEL * .08, t0 + i * (len / steps), .006);
      g.gain.setTargetAtTime(LEVEL, t0 + len, .03);
    },
  };
})();

/* ---------- music ----------
   Two pieces made up live in the browser, so they never loop the same way twice.
   Lobby: slow, warm cinema foyer jazz. Chords wander, a soft vibraphone plays a few notes now and then.
   Game: a light, driving pulse with plucked arpeggios. Changes pattern every few bars.
   Starts quiet, fades between the two, and steps back when the countdown warning plays. */
const music = (() => {
  const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
  // chords as MIDI notes, with where each one likes to go next
  const LOBBY = {
    bpm: 70,
    chords: { I: [62, 66, 69, 73], vi: [59, 62, 66, 69], ii: [64, 67, 71, 74], V: [57, 61, 64, 67], IV: [67, 71, 74, 78], iii: [66, 69, 73, 76], bVII: [60, 64, 67, 71] },
    next: { I: ["vi", "ii", "IV", "iii"], vi: ["ii", "IV", "V"], ii: ["V", "V", "bVII"], V: ["I", "I", "vi"], IV: ["I", "ii", "V", "bVII"], iii: ["vi", "IV"], bVII: ["I", "IV"] },
    scale: [62, 64, 66, 69, 71, 74, 76, 78, 81],
  };
  const GAME = {
    bpm: 112,
    chords: { i: [57, 60, 64], VI: [53, 57, 60], III: [60, 64, 67], VII: [55, 59, 62], iv: [62, 65, 69], V: [52, 56, 59] },
    next: { i: ["VI", "VII", "iv", "III"], VI: ["III", "VII", "iv"], III: ["VII", "VI", "iv"], VII: ["i", "III", "VI"], iv: ["V", "i", "VI"], V: ["i", "i", "VI"] },
  };
  let track = null, want = "lobby", bus = null, nextT = 0, beat = 0, chord = null, timer = 0, pattern = 0, started = false;
  const pick = a => a[Math.random() * a.length | 0];
  function voice(f, at, dur, gain, type = "sine", attack = .02, release = .3) {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.setTargetAtTime(0, at + dur, release / 3);
    o.connect(g); g.connect(bus); o.start(at); o.stop(at + dur + release + .1);
    return o;
  }
  function lobbyBeat(at, b, spb) {
    const T = LOBBY;
    if (b % 4 === 0) {
      chord = chord ? pick(T.next[chord]) : "I";
      // soft pad: two slightly detuned voices per note, slow fade in
      T.chords[chord].forEach((n, i) => {
        const f = NOTE(n - (i === 0 ? 12 : 0));
        voice(f, at, spb * 3.6, .018, "triangle", .5, 1.2);
        voice(f * 1.003, at, spb * 3.6, .012, "sine", .6, 1.2);
      });
    }
    // walking bass
    const ch = T.chords[chord], bn = (b % 4 === 0 ? ch[0] : pick([ch[0], ch[1], ch[2], ch[0] + 2, ch[0] - 1])) - 24;
    voice(NOTE(bn), at, spb * .8, .05, "sine", .01, .15);
    // brushes on 2 and 4
    if (b % 2 === 1) noise(AC, { at: at - AC.currentTime, dur: .18, gain: .012, freq: 6000, q: .6, type: "bandpass", bus });
    // vibraphone: a few notes, with rests, never a fixed tune
    if (Math.random() < .3) {
      const n = pick(T.scale.filter(x => ch.some(c => (x - c) % 12 === 0)).concat(T.scale)), off = Math.random() < .5 ? 0 : spb / 2;
      const o = voice(NOTE(n + 12), at + off, spb * .6, .03, "sine", .005, 1.4);
      const lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 3;
      lfo.connect(lg); lg.connect(o.frequency); lfo.start(at); lfo.stop(at + spb * 2.2);
    }
  }
  function gameBeat(at, b, spb) {
    const T = GAME;
    if (b % 8 === 0) { chord = chord ? pick(T.next[chord]) : "i"; if (b % 32 === 0) pattern = Math.random() * 4 | 0; }
    const ch = T.chords[chord];
    // bass pulse on the beat, a little push on the off beat now and then
    voice(NOTE(ch[0] - 24), at, spb * .45, .06, "triangle", .005, .08);
    if (Math.random() < .25) voice(NOTE(ch[0] - 24), at + spb / 2, spb * .3, .035, "triangle", .005, .06);
    // plucked arpeggio in eighth notes, pattern changes every few bars
    const shapes = [[0, 1, 2, 1], [0, 2, 1, 2], [2, 1, 0, 1], [0, 1, 2, 0]], shape = shapes[pattern];
    for (let k = 0; k < 2; k++) {
      if (b % 16 >= 14 && Math.random() < .5) continue; // a little breathing room at the end of a phrase
      const idx = shape[(b * 2 + k) % 4], oct = (b % 16) >= 8 ? 12 : 0;
      voice(NOTE(ch[idx] + 12 + oct), at + k * spb / 2, spb * .3, .028, "triangle", .003, .12);
    }
    // shaker sixteenths, very soft
    for (let k = 0; k < 4; k++) noise(AC, { at: at + k * spb / 4 - AC.currentTime, dur: .05, gain: k % 2 ? .006 : .01, freq: 8000, q: .8, type: "bandpass", bus });
  }
  function schedule() {
    if (!track || !AC) return;
    const T = track === "game" ? GAME : LOBBY, spb = 60 / T.bpm;
    while (nextT < AC.currentTime + .5) {
      (track === "game" ? gameBeat : lobbyBeat)(nextT, beat, spb);
      nextT += spb; beat++;
    }
  }
  function play(name) {
    if (!AC || !soundOn || S.music <= 0 || document.hidden) name = null;
    if (name === track) return;
    // fade the old track out on its own bus, start the new one on a fresh bus
    if (bus) { const old = bus; old.gain.setTargetAtTime(0, AC.currentTime, .4); setTimeout(() => old.disconnect(), 2500); }
    track = name; clearInterval(timer); bus = null;
    if (!name) return;
    bus = AC.createGain(); bus.gain.value = 0; bus.connect(MUG);
    bus.gain.setTargetAtTime(1, AC.currentTime + .2, .8);
    nextT = AC.currentTime + .25; beat = 0; chord = null; pattern = 0;
    schedule(); timer = setInterval(schedule, 120);
  }
  return {
    duck: false,
    // music can only start after the player has clicked or tapped something
    start() { if (!soundOn) return; audio(); started = true; applyVolume(); this.sync(); setTimeout(() => neonHum.sync(), 50); },
    set(name) { want = name; if (started) play(name); },
    sync() { if (started) play(want); },
    setDuck(on) { if (this.duck === on) return; this.duck = on; applyVolume(); },
  };
})();
["pointerdown", "keydown"].forEach(ev => addEventListener(ev, () => music.start(), { once: true, capture: true }));
document.addEventListener("visibilitychange", () => { music.sync(); neonHum.sync(); });
document.addEventListener("fid:flicker", e => { if (!$("home").classList.contains("hide")) sfx.neon(e.detail && e.detail.big); });

// The settings gear spins two full turns, easing in and out, with the reel sound in step.
function spinGear() {
  const svg = document.querySelector("#setBtn svg"); if (!svg) return;
  const T = .9, turns = 720, ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const inv = y => y < .5 ? Math.cbrt(y / 4) : 1 - Math.cbrt(2 * (1 - y)) / 2;
  sfx.reel(Array.from({ length: turns / 30 }, (_, i) => T * inv((i + 1) / (turns / 30))), T);
  if (S.calm) return;
  const t0 = performance.now();
  (function frame(now) {
    const x = Math.min(1, (now - t0) / (T * 1000));
    svg.style.transform = `rotate(${ease(x) * turns}deg)`;
    if (x < 1) requestAnimationFrame(frame); else svg.style.transform = "";
  })(t0);
}

/* ---------- settings ---------- */
function openSettings() {
  closeAll();
  const sw = (id, on, label, note) => `<label class="chk sw"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span>${label}${note ? `<br><small>${note}</small>` : ""}</span></label>`;
  const sl = (id, v, label) => `<label class="slider" for="${id}"><span>${label}</span><input type="range" id="${id}" min="0" max="100" step="5" value="${Math.round(v * 100)}"><b id="${id}V">${Math.round(v * 100)}%</b></label>`;
  $("setBox").innerHTML = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>
    <h2>Settings</h2>
    <h3>Sound</h3>
    ${sw("sSound", soundOn, "Sound on")}
    ${sl("sMus", S.music, "Music")}
    ${sl("sFx", S.fx, "Sound effects")}
    ${sl("sCd", S.cd, "Countdown heartbeat")}
    <h3>Game</h3>
    ${sw("sCount", S.countdown, "Countdown warning", "The timer turns red and the heartbeat plays when time is running low")}
    ${sw("sPost", S.posters, "Show film posters", "The poster of each correct answer appears under the box")}
    ${sw("sFacts", S.facts, "Film fact after each game")}
    ${sw("sRem", S.remember, "Remember my round length", "Otherwise every visit starts on 1 minute")}
    <h3>Display</h3>
    ${sw("sCalm", S.calm, "Reduce animations", "Turns off the flicker, chasing bulbs and moving effects. The page will refresh.")}
    <div class="mact"><button class="btn" id="sReset">Reset to default</button><button class="btn primary" data-close>Done</button></div>`;
  $("setOv").classList.remove("hide");
}
$("setOv").addEventListener("click", e => { if (e.target.closest("[data-close]")) { sfx.close(); closeAll(); } else if (e.target === $("setOv")) closeAll(); });
$("setOv").addEventListener("input", e => {
  const t = e.target;
  if (t.id === "sFx" || t.id === "sCd" || t.id === "sMus") {
    S[{ sFx: "fx", sCd: "cd", sMus: "music" }[t.id]] = t.value / 100; $(t.id + "V").textContent = t.value + "%"; applyVolume(); saveSettings();
  }
});
$("setOv").addEventListener("change", e => {
  const t = e.target;
  // a quick preview when a slider is let go
  if (t.id === "sFx") { if (soundOn) { streak = 2; sfx.correct(); } return; }
  if (t.id === "sCd") { if (soundOn) sfx.pulse(3, 10); return; }
  if (t.id === "sMus") { music.start(); return; }
  if (t.id === "sSound") { soundOn = t.checked; local.set("sound", soundOn); renderSound(); music.sync(); neonHum.sync(); if (soundOn) sfx.correct(); streak = 0; return; }
  const map = { sCount: "countdown", sPost: "posters", sFacts: "facts", sRem: "remember", sCalm: "calm" };
  if (!map[t.id]) return;
  S[map[t.id]] = t.checked; saveSettings();
  if (t.id === "sRem") local.set("mode", t.checked ? mode : null);
  if (t.id === "sCalm") { toast("Refreshing"); setTimeout(() => location.reload(), 500); }
});
$("setOv").addEventListener("click", e => {
  if (!e.target.closest("#sReset")) return;
  const calmBefore = S.calm;
  Object.assign(S, SET_DEFAULTS); saveSettings(); local.set("mode", null);
  soundOn = true; local.set("sound", true); renderSound(); applyVolume();
  if (calmBefore) { location.reload(); return; }
  openSettings(); toast("Settings reset");
});
function renderCta() {
  const c = $("endCta"), r = pending && pending.result;
  if (!r) return;
  if (r.error) { c.innerHTML = `<p style="margin:0">${esc(r.error)}</p>`; return; }
  if (r.offline) { c.innerHTML = `<p style="margin:0"><b>Played offline.</b> <span style="color:var(--mute)">${me ? "Your score will be saved and go on the leaderboard as soon as you're back online." : "Create an account to save your scores."}</span></p>`; return; }
  if (r.daily) {
    c.innerHTML = !me && r.score > 0
      ? `<div class="cta"><p><b>Want this on today's board?</b><br><span style="color:var(--mute)">Create an account and your ${r.score} goes on the daily challenge board.</span></p><button class="btn primary" data-su>Create account</button></div>`
      : `<div class="cta"><p style="margin:0">${r.rank ? `<b>You're #${Number(r.rank).toLocaleString()} of ${Number(r.total).toLocaleString()} today.</b> ` : ""}<span style="color:var(--mute)">A new challenge starts at midnight.</span></p><button class="btn" data-daily>See today's board</button></div>`;
    return;
  }
  if (!me) {
    c.innerHTML = r.score > 0
      ? `<div class="cta"><p><b>Want this on the leaderboard?</b><br><span style="color:var(--mute)">Create an account and your ${r.score} goes on the ${r.mode} minute board.</span></p><button class="btn primary" data-su>Create account</button></div>`
      : `<p style="margin:0;color:var(--mute)">Have another go. Every film you name counts.</p>`;
    return;
  }
  c.innerHTML = r.best ? `<p style="margin:0"><b>Score saved.</b> Your best is ${r.best}, which ranks you #${Number(r.rank).toLocaleString()} of ${Number(r.total).toLocaleString()} on the ${r.mode} minute board.</p>` : `<p style="margin:0;color:var(--mute)">Name at least one film to get on the board.</p>`;
}
$("endCoins").addEventListener("click", e => { if (e.target.closest("[data-packs]")) { sfx.join(); openPacks(); } });
$("endCta").addEventListener("click", e => { if (e.target.closest("[data-daily]")) { sfx.join(); openDaily(); } });
$("endBtn").onclick = () => {
  const b = $("endBtn");
  // the daily challenge is one try only, so a stray tap mustn't end it
  if (game && game.daily && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Tap again to end"; setTimeout(() => { delete b.dataset.sure; b.textContent = "End game"; }, 3000); return; }
  delete b.dataset.sure; b.textContent = "End game";
  sfx.stop(); finish(false);
};
$("again").onclick = () => { sfx.start(); start(); };
$("playBtn").onclick = () => { sfx.start(); start(); };
const goHome = () => { sfx.home(); show("home"); loadBoard(); loadDaily(); loadPacks(); };
$("homeBtn").onclick = goHome;
$("homeIcon").onclick = goHome;
$("share").onclick = async () => {
  sfx.share();
  if (!pending) return;
  const t = `I named ${pending.score} film${pending.score === 1 ? "" : "s"} in ${pending.mode} minute${pending.mode > 1 ? "s" : ""} on Fidelio${pending.result.daily ? `'s daily challenge (${dayName(pending.result.category)})` : ""}. Can you beat me? ${location.origin}`;
  try { await navigator.clipboard.writeText(t); $("share").textContent = "Copied"; } catch (e) { $("share").textContent = "Copy failed"; }
  setTimeout(() => $("share").textContent = "Share score", 1800);
};
async function claimPending() {
  const p = local.get("pending", null);
  if (!p || !me) return;
  local.set("pending", null);
  if (Date.now() - p.at > 23 * 3600 * 1000) return;
  try {
    const r = await rpc("claim_game", { p_game: p.id });
    if (r.claimed && r.score > 0) {
      toast(r.daily ? `Your score of ${r.score} is now on today's challenge board` : `Your score of ${r.score} is now on the ${r.mode} minute board`);
      loadBoard(); loadPacks();
      if (r.daily) { await loadDaily(); if (pending && pending.id === p.id && daily && daily.mine) { pending.result = { ...pending.result, rank: daily.mine.rank, total: daily.total }; renderCta(); } return; }
      if (pending && pending.id === p.id) {
        const m = await rpc("leaderboard_meta", { p_mode: r.mode, p_country: null });
        if (m && m.me) pending.result = { ...pending.result, best: m.me.score, rank: m.me.rank, total: m.total };
        renderCta();
      }
    }
  } catch (e) {}
}

/* ---------- friends ---------- */
const frow = (p, right, click) => `<div class="frow ${click ? "click" : ""}" data-name="${esc(p.username)}">${avHtml(p.avatar)}<span class="nm">${esc(p.username)}<small>${esc(p.country || "")}</small></span>${right}</div>`;
async function loadFriends() {
  if (!me) { fr = { friends: [], incoming: [], outgoing: [] }; renderHdr(); return; }
  try { fr = await rpc("my_friends"); } catch (e) {}
  renderHdr();
  if (!$("frOv").classList.contains("hide")) renderFr();
}
function renderFr() {
  const b = $("frBox");
  if (!me) {
    b.innerHTML = `<h2>Friends</h2><p style="color:var(--mute)">Create an account to add friends and compare stats.</p><div class="mact"><button class="btn" data-close>Close</button><button class="btn primary" data-su>Create account</button></div>`;
    return;
  }
  b.innerHTML = `<h2>Friends</h2><h3>Add a friend</h3><form class="addf" id="addF"><input id="fIn" autocomplete="off" placeholder="Their username" aria-label="Friend's username"><button class="btn primary">Send request</button></form><div class="msg" id="fMsg" aria-live="polite"></div>`
    + (fr.incoming.length ? `<h3>Friend requests</h3>` + fr.incoming.map(p => frow(p, `<button class="btn primary" data-acc="${esc(p.username)}">Accept</button><button class="btn" data-dec="${esc(p.username)}">Decline</button>`)).join("") : "")
    + (fr.outgoing.length ? `<h3>Sent</h3>` + fr.outgoing.map(p => frow(p, `<button class="btn" data-cancel="${esc(p.username)}">Cancel</button>`)).join("") : "")
    + `<h3>Your friends (${fr.friends.length})</h3>`
    + (fr.friends.length ? fr.friends.map(p => frow(p, `<span class="link" style="min-height:0">View</span>`, true)).join("") : `<p class="note" style="text-align:left">No friends yet. Add someone by their username.</p>`)
    + `<div class="mact"><button class="btn" data-close>Close</button></div>`;
  $("addF").onsubmit = async e => {
    e.preventDefault();
    const v = $("fIn").value.trim(), m = $("fMsg");
    if (!v) { m.style.color = "var(--red)"; m.textContent = "Type a username first."; return; }
    try {
      const r = await rpc("send_friend_request", { p_username: v });
      await loadFriends();
      toast(r === "accepted" ? `You and ${v} are now friends` : `Friend request sent to ${v}`);
      loadBoard();
    } catch (err) { m.style.color = "var(--red)"; m.textContent = err.message; }
  };
}
async function openFr() { sfx.friends(); closeAll(); renderFr(); $("frOv").classList.remove("hide"); await loadFriends(); const f = $("fIn"); if (f) f.focus(); }
$("frBox").addEventListener("click", async e => {
  const t = e.target;
  if (t.closest("[data-close]")) { sfx.friendsBye(); closeAll(); return; }
  try {
    const a = t.closest("[data-acc]"), d = t.closest("[data-dec]"), c = t.closest("[data-cancel]"), r = t.closest(".frow.click");
    if (a) { await rpc("respond_friend_request", { p_username: a.dataset.acc, p_accept: true }); toast(`You and ${a.dataset.acc} are now friends`); await loadFriends(); loadBoard(); }
    else if (d) { await rpc("respond_friend_request", { p_username: d.dataset.dec, p_accept: false }); await loadFriends(); }
    else if (c) { await rpc("cancel_friend_request", { p_username: c.dataset.cancel }); await loadFriends(); }
    else if (r) openProfile(r.dataset.name);
  } catch (err) { toast(err.message); }
});

/* ---------- profiles ---------- */
async function openProfile(name) {
  if (!configured) return;
  let p;
  try { p = await rpc("get_profile", { p_username: name }); } catch (e) { toast(e.message); return; }
  const b = $("pfBox");
  b.dataset.name = p.username;
  let body;
  if (p.stats) {
    body = `<table class="stats"><thead><tr><th>Round</th><th>Best</th><th>Global</th><th>${esc(p.country || "Country")}</th></tr></thead><tbody>`
      + p.stats.map(s => s.score
        ? `<tr><td>${s.mode} min</td><td><b>${s.score}</b></td><td>#${Number(s.rank).toLocaleString()} <span style="color:var(--mute)">of ${Number(s.total).toLocaleString()}</span></td><td>#${Number(s.country_rank).toLocaleString()}</td></tr>`
        : `<tr><td>${s.mode} min</td><td colspan="3" style="color:var(--mute);text-align:left">Not played yet</td></tr>`).join("")
      + `</tbody></table>`;
    body += `<div class="films-head"><h3 style="margin:0">Films guessed</h3><select id="fsort" aria-label="Sort films"><option value="recent">Recently guessed</option><option value="most">Most guessed</option><option value="az">A to Z</option><option value="old">First guessed</option><option value="year_asc">Release date, earliest first</option><option value="year_desc">Release date, latest first</option></select></div><input class="search fsearch" id="fsearch" type="search" placeholder="${p.is_me ? "Search your films" : "Search their films"}" aria-label="Search films guessed" autocomplete="off">`
      + `<p class="films-prog" id="fprog"></p><div class="films-bar"><i id="fbar"></i></div><div class="posters" id="posters"></div><button class="btn hide" id="fmore" style="width:100%;margin-top:10px">Show more</button>`;
    if (p.is_friend && !p.is_me) body += `<div class="vsbox"><div><h3 style="margin:0">Versus</h3><p class="vsrec" id="vsRec">Loading your record…</p></div><button class="btn primary" data-vs>Challenge</button></div>`;
    if (p.is_friend) body += `<p style="text-align:right;margin:10px 0 0"><button class="link" data-rep>Report</button> <button class="link" data-rm>Remove friend</button></p><div id="repBox"></div>`;
    if (p.is_me) body += `<h3>Username</h3><div id="unBox"><button class="btn" data-un>Change username</button></div>`;

    if (p.is_me) body += `<h3>Privacy</h3><label class="chk"><input type="checkbox" id="showC" ${p.show_country ? "checked" : ""}> <span>Show my country on leaderboards<br><small style="color:var(--mute)">Off by default. Country boards still count you either way. Friends can always see it.</small></span></label>`
      + `<h3>Your data</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-copy>Copy my data</button><button class="btn danger" data-del>Delete account</button></div><div id="delBox"></div>`;
  } else if (!me) {
    body = `<div class="lock"><p style="margin:0 0 12px">Create an account to add ${esc(p.username)} as a friend and see their stats.</p><button class="btn primary" data-su>Create account</button></div>`;
  } else {
    body = `<div class="lock"><p style="margin:0 0 12px">Become friends to see ${esc(p.username)}'s stats and leaderboard places.</p>${p.request_received ? `<button class="btn primary" data-pacc>Accept friend request</button>` : p.request_sent ? `<button class="btn" disabled>Request sent</button>` : `<button class="btn primary" data-padd>Send friend request</button>`}</div><p style="text-align:right;margin:10px 0 0"><button class="link" data-rep>Report player</button></p><div id="repBox"></div>`;
  }
  b.innerHTML = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div><div class="pfh">${p.is_me ? `<button type="button" class="pfavbtn" data-pfav aria-label="Change profile picture" title="Change profile picture" aria-expanded="false">${avHtml(p.avatar, "av lg")}<span class="pfedit" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg></span></button>` : avHtml(p.avatar, "av lg")}<div><h2 class="pfname" style="margin:0">${esc(p.username)}${p.is_me ? " (you)" : ""}${typeof p.streak === "number" ? `<span class="streak pf ${streakIcon(p.streak).m ? "has-ms" : ""}" title="${p.streak} day streak. Best: ${p.best_streak} day${p.best_streak === 1 ? "" : "s"}">${streakIcon(p.streak).html}${p.streak}</span>` : ""}${p.discovered ? `<button type="button" class="discbadge" data-disc aria-expanded="false" title="${p.discovered} film${p.discovered === 1 ? "" : "s"} discovered first. Tap to see them">${fameStar(48, "dstar", p.discovered)}</button>` : ""}</h2>${typeof p.best_streak === "number" ? `<span class="pfbest">Best streak: ${p.best_streak} day${p.best_streak === 1 ? "" : "s"}</span>` : ""}<span style="color:var(--mute)">${esc(p.country || "Country hidden")}${p.is_friend ? ` · <span style="color:var(--blue);font-weight:600">Friend</span>` : ""}</span></div></div>${p.discovered ? `<div class="discpanel hide" id="discPanel"></div>` : ""}${p.is_me ? `<div class="pfavpick hide" id="pfAvPick"><p class="note" style="margin:0 0 8px">Pick a new profile picture</p><div class="avs" id="pfAvs">${AVS.map((a, i) => `<button type="button" aria-pressed="${i === p.avatar}" data-pa="${i}" style="background:${a[1]}" aria-label="Avatar ${i + 1}"><svg><use href="#${a[0]}"/></svg></button>`).join("")}</div></div>` : ""}${body}<div class="mact"><button class="btn" data-close>Close</button></div>`;
  b.classList.toggle("wide", !!p.stats);
  closeAll(); $("pfOv").classList.remove("hide");
  if (p.is_friend && !p.is_me) showRecord(p.username, $("vsRec"));
  if (p.stats) { filmsState = { name: p.username, sort: "recent", search: "", offset: 0, total: 0 }; loadFilms(true); }
}

/* Films guessed: a poster wall of every film the player has named, like a film diary. */
const POSTER = "https://image.tmdb.org/t/p/w185";
let filmsState = null;
const discTag = name => `<span class="disctag" title="Discovered by ${esc(name)}">${fameStar(11)}<i>Discovered by: <b>${esc(name)}</b></i></span>`;
const posterTile = f => {
  const meta = `${esc(f.title)}${f.year ? ` (${f.year})` : ""}`;
  const times = f.times > 1 ? `Guessed ${f.times} times` : "Guessed once";
  const art = f.poster
    ? `<img src="${POSTER}${esc(f.poster)}" alt="${meta}" loading="lazy" decoding="async">`
    : `<span class="noposter">${esc(f.title)}</span>`;
  return `<figure class="poster" tabindex="0" data-film="${f.id}" title="${meta} · ${times}">${art}<figcaption><b>${esc(f.title)}</b>${f.year ? `<span>${f.year}</span>` : ""}<span>${times}</span></figcaption></figure>`;
};
// Opening a poster: a bigger poster with what the film is about, its age rating and its average rating.
// Facts for the back of the card. Big films have a hand written one; every film also gets
// facts worked out from its data. Each flip shows a different one.
const money = n => n >= 1e9 ? `$${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} billion` : n >= 1e6 ? `$${Math.round(n / 1e6)} million` : `$${Math.round(n / 1e3)},000`;
const LANG = (() => { try { return new Intl.DisplayNames(["en"], { type: "language" }); } catch (e) { return null; } })();
function filmFacts(f) {
  const out = [], late = [];
  if (f.fact) out.push(f.fact);
  if (f.budget >= 100000 && f.revenue >= 100000) {
    const x = f.revenue / f.budget;
    if (x >= 10) out.push(`It made ${money(f.revenue)} worldwide, around ${Math.round(x)} times what it cost to make.`);
    else if (x >= 1.5) out.push(`It cost ${money(f.budget)} to make and took ${money(f.revenue)} at the box office.`);
    else if (x < .8) out.push(`It cost ${money(f.budget)} to make but only took ${money(f.revenue)} in cinemas.`);
  } else if (f.revenue >= 5e8) out.push(`It took ${money(f.revenue)} at the box office worldwide.`);
  if (f.director) out.push(`It was directed by ${f.director}${f.director_films >= 5 ? `, who has made at least ${f.director_films} well known films` : ""}.`);
  if (f.collection && f.collection_size > 1) out.push(`It's part ${f.collection_pos} of the ${f.collection.replace(/\s*collection$/i, "")} series.`);
  if (f.lang && f.lang !== "en" && LANG) { const l = LANG.of(f.lang); if (l && l !== f.lang) out.push(`It was originally made in ${l}.`); }
  if (f.released) {
    const d = new Date(f.released + "T12:00:00"), now = new Date(), age = now.getFullYear() - d.getFullYear();
    if (d.getMonth() === now.getMonth() && age > 0) out.push(`It turns ${age} this month. It came out on ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`);
    else if (d.getDate() === 13 && d.getDay() === 5) out.push(`It came out on Friday the 13th.`);
    else if (age >= 1) out.push(`It came out on a ${d.toLocaleDateString("en-GB", { weekday: "long" })}, ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`);
  }
  if (f.year && f.year_rank && f.year_rank <= 10) out.push(`It's the ${ordinal(f.year_rank)} most rated film of ${f.year} on TMDB.`);
  if (f.rating_pct >= 90) out.push(`Its average rating puts it in the top ${Math.max(1, 100 - f.rating_pct)}% of well known films.`);
  if (f.runtime >= 150) out.push(`At ${Math.floor(f.runtime / 60)} hours ${f.runtime % 60} minutes, it's longer than most films.`);
  else if (f.runtime && f.runtime <= 85) out.push(`At just ${f.runtime} minutes, it's shorter than most feature films.`);
  if (f.genres && f.genres.length > 2) out.push(`It mixes ${f.genres.slice(0, -1).join(", ")} and ${f.genres[f.genres.length - 1]}.`);
  // facts about Fidelio itself only when there's nothing better, and never first
  if (f.named >= 25) late.push(`It's been named ${f.named.toLocaleString()} times in Fidelio games so far.`);
  if (out.length < 2 && f.votes_pct < 30) late.push(`It's one of the lesser known films here, so naming it is a proper deep cut.`);
  if (!out.length && !late.length) out.push(`It has ${f.votes_pct >= 50 ? "more" : "fewer"} ratings on TMDB than most films.`);
  return out.concat(late.slice(0, 1));
}
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
async function openFilm(id, img) {
  if (!id) return;
  const box = $("filmBox");
  box.innerHTML = `<div class="xwrap"><button class="xbtn" data-fclose aria-label="Close" title="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div><div class="fd"><div class="fdp">${img ? `<img src="${img.src.replace("/w185/", "/w500/")}" alt="">` : ""}</div><div class="fdt"><p class="note">Loading…</p></div></div>`;
  $("filmOv").classList.remove("hide");
  let f;
  try { f = await rpc("film_details", { p_id: id }); } catch (e) { box.querySelector(".fdt").innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  if (!f) return;
  const bits = [f.year, f.runtime ? `${Math.floor(f.runtime / 60) ? Math.floor(f.runtime / 60) + "h " : ""}${f.runtime % 60}m` : null].filter(Boolean).join(" · ");
  const stars = f.rating != null ? `<span class="fdr" title="Average rating on TMDB"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5L2.5 9.4l6.6-.8z"/></svg>${Number(f.rating).toFixed(1)}<small>/10</small></span>` : "";
  const cert = f.cert ? `<span class="fdc" title="Age rating">${esc(f.cert)}</span>` : "";
  // the poster is a card: tap it to flip it over and read a fact about the film
  const front = f.poster ? `<img src="https://image.tmdb.org/t/p/w500${esc(f.poster)}" alt="Poster for ${esc(f.title)}">` : `<span class="noposter">${esc(f.title)}</span>`;
  box.querySelector(".fdp").innerHTML = `<button class="flip" type="button" aria-pressed="false" aria-label="Flip the poster for a fact about ${esc(f.title)}"><span class="flip-in"><span class="flip-front">${front}</span><span class="flip-back"><span class="fb-k">Did you know?</span><span class="fb-t"></span><span class="fb-n"></span><span class="fb-s">Tap to flip back</span></span></span></button><p class="flip-hint">Tap the poster to flip it</p>`;
  const card = box.querySelector(".flip");
  if (f.by) box.insertAdjacentHTML("beforeend", `<div class="fdisc">${discTag(f.by)}</div>`);
  card._facts = filmFacts(f); card._i = -1;
  box.querySelector(".fdt").innerHTML = `<h2>${esc(f.title)}</h2>${bits ? `<p class="fdm">${esc(bits)}</p>` : ""}${f.director ? `<p class="fdd">Directed by <b>${esc(f.director)}</b></p>` : ""}<p class="fdpop">${f.guessed ? `Guessed <b>${f.guessed.toLocaleString()}</b> time${f.guessed === 1 ? "" : "s"} on Fidelio${f.guessed_players > 1 ? ` by ${f.guessed_players.toLocaleString()} players` : ""}` : "Nobody's guessed this one yet"}</p>${stars || cert ? `<div class="fdb">${cert}${stars}</div>` : ""}<p class="fdo">${f.overview ? esc(f.overview) : "No summary available yet."}</p><p class="fds">Details from TMDB</p>`;
}
$("filmOv").addEventListener("click", e => {
  if (e.target === $("filmOv") || e.target.closest("[data-fclose]")) { if (e.target.closest("[data-fclose]")) sfx.close(); $("filmOv").classList.add("hide"); return; }
  const fl = e.target.closest(".flip");
  if (fl) {
    const on = fl.getAttribute("aria-pressed") !== "true";
    // a new fact every time it flips over
    if (on && fl._facts && fl._facts.length) {
      fl._i = (fl._i + 1) % fl._facts.length;
      fl.querySelector(".fb-t").textContent = fl._facts[fl._i];
      fl.querySelector(".fb-n").textContent = fl._facts.length > 1 ? `Fact ${fl._i + 1} of ${fl._facts.length} · flip again for another` : "";
    }
    fl.setAttribute("aria-pressed", on); sfx.ticket();
  }
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("filmOv").classList.contains("hide")) { e.stopImmediatePropagation(); $("filmOv").classList.add("hide"); } }, true);
$("pfBox").addEventListener("keydown", e => { const tile = e.target.closest && e.target.closest(".poster"); if (tile && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openFilm(+tile.dataset.film, tile.querySelector("img")); } });
async function loadFilms(reset) {
  const st = filmsState; if (!st) return;
  if (reset) { st.offset = 0; $("posters").innerHTML = `<p class="note" style="grid-column:1/-1">Loading films…</p>`; }
  try {
    const r = await rpc("profile_films", { p_username: st.name, p_sort: st.sort, p_offset: st.offset, p_limit: 60, p_search: st.search || null });
    if (filmsState !== st) return;
    st.total = r.total;
    const pct = r.all_films ? (r.total / r.all_films * 100) : 0;
    $("fprog").textContent = `${Number(r.total).toLocaleString()} of ${Number(r.all_films).toLocaleString()} films · ${pct < 1 && r.total ? pct.toFixed(1) : Math.round(pct)}%`;
    $("fbar").style.width = Math.max(r.total ? 1 : 0, pct) + "%";
    const html = r.films.map(posterTile).join("");
    const empty = st.search ? `No films matching "${esc(st.search)}".` : "No films yet. Every film named in a round shows up here.";
    if (reset) $("posters").innerHTML = html || `<p class="note" style="grid-column:1/-1;text-align:left">${empty}</p>`;
    else $("posters").insertAdjacentHTML("beforeend", html);
    st.offset += r.films.length;
    $("fmore").classList.toggle("hide", st.offset >= (r.matches ?? r.total));
  } catch (e) { $("posters").innerHTML = `<p class="note" style="grid-column:1/-1">${esc(e.message)}</p>`; }
}
let fsearchT = 0;
$("pfBox").addEventListener("input", e => {
  if (e.target.id !== "fsearch" || !filmsState) return;
  clearTimeout(fsearchT);
  const v = e.target.value.trim();
  fsearchT = setTimeout(() => { if (filmsState && filmsState.search !== v) { filmsState.search = v; loadFilms(true); } }, 250);
});
$("pfBox").addEventListener("change", e => {
  if (e.target.id === "fsort" && filmsState) { filmsState.sort = e.target.value; loadFilms(true); }
});
$("pfBox").addEventListener("click", async e => {
  const t = e.target, n = $("pfBox").dataset.name;
  if (t.id === "fmore") { loadFilms(false); return; }
  const dp = t.closest("[data-dfilm]");
  if (dp) { openFilm(+dp.dataset.dfilm, dp.querySelector("img")); return; }
  const tile = t.closest(".poster");
  if (tile) { openFilm(+tile.dataset.film, tile.querySelector("img")); return; }
  if (t.closest("[data-close]")) { sfx.close(); closeAll(); return; }
  try {
    if (t.closest("[data-vs]")) { openFriendsPlay({ tab: "host", invite: n }); return; }
    if (t.closest("[data-padd]")) { const r = await rpc("send_friend_request", { p_username: n }); toast(r === "accepted" ? `You and ${n} are now friends` : `Friend request sent to ${n}`); await loadFriends(); openProfile(n); loadBoard(); return; }
    if (t.closest("[data-pacc]")) { await rpc("respond_friend_request", { p_username: n, p_accept: true }); toast(`You and ${n} are now friends`); await loadFriends(); openProfile(n); loadBoard(); return; }
    if (t.closest("[data-rm]")) { await rpc("remove_friend", { p_username: n }); await loadFriends(); openProfile(n); loadBoard(); return; }
    if (t.closest("[data-rep]")) {
      $("repBox").innerHTML = `<div class="confirm rep"><b>Report ${esc(n)}</b>${[["username", "Offensive username"], ["cheating", "Cheating or fake scores"], ["other", "Something else"]].map(([v, l], i) => `<label><input type="radio" name="rr" value="${v}" ${i ? "" : "checked"}> ${l}</label>`).join("")}<textarea id="repTxt" maxlength="500" placeholder="Anything else we should know? Optional" style="width:100%;min-height:70px;border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--bg);font:inherit;margin-top:6px"></textarea><div class="mact" style="margin-top:8px"><button class="btn" data-repx>Cancel</button><button class="btn primary" data-reps>Send report</button></div></div>`;
      return;
    }
    if (t.closest("[data-repx]")) { $("repBox").innerHTML = ""; return; }
    if (t.closest("[data-reps]")) {
      const reason = (document.querySelector('input[name="rr"]:checked') || {}).value || "other";
      await rpc("report_player", { p_username: n, p_reason: reason, p_details: $("repTxt").value.trim() || null });
      $("repBox").innerHTML = ""; toast("Thanks. We'll review this report."); return;
    }
    if (t.closest("[data-un]")) {
      const info = await rpc("username_change_info");
      const box = $("unBox"); sfx.flap();
      if (!info.credits) {
        const when = new Date(info.next_at).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
        box.innerHTML = `<div class="confirm unbox"><p class="uncred"><b>0</b> name changes left</p><p class="note" style="margin:4px 0 0">You get one name change a week. Your next one is ready on ${esc(when)}.</p><div class="mact"><button class="btn" data-unx>OK</button></div></div>`;
        return;
      }
      box.innerHTML = `<div class="confirm unbox"><p class="uncred"><b>1</b> name change left</p><p class="note" style="margin:4px 0 8px">You get one name change a week and they don't build up. Nobody else can have the same name.</p>
        <label for="unIn">New username</label><input id="unIn" maxlength="16" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(me.username)}">
        <p class="vserr" id="unErr"></p><div class="mact"><button class="btn" data-unx>Cancel</button><button class="btn primary" data-uns>Change username</button></div></div>`;
      const i = $("unIn"); i.focus(); i.select();
      i.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); document.querySelector("[data-uns]").click(); } };
      return;
    }
    if (t.closest("[data-unx]")) { $("unBox").innerHTML = `<button class="btn" data-un>Change username</button>`; return; }
    if (t.closest("[data-uns]")) {
      const n = $("unIn").value.trim(), err = $("unErr"), go = t.closest("[data-uns]");
      if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) { err.textContent = "Usernames need 3 to 16 letters, numbers or underscores."; return; }
      if (n === me.username) { err.textContent = "That's already your username."; return; }
      go.disabled = true;
      try {
        const r = await rpc("change_username", { p_username: n });
        me.username = r.username; renderHdr(); loadBoard(); loadFriends();
        toast(`You're now ${r.username}`); sfx.correct();
        openProfile(r.username);
      } catch (x) { err.textContent = x.message; go.disabled = false; }
      return;
    }
    const db = t.closest("[data-disc]");
    if (db) {
      const panel = $("discPanel"), open = panel.classList.toggle("hide") === false;
      db.setAttribute("aria-expanded", open);
      if (!open) { sfx.close(); return; }
      sfx.firstFind();
      if (!panel.dataset.loaded) {
        panel.innerHTML = `<p class="note" style="margin:0">Loading…</p>`;
        const list = await rpc("profile_discoveries", { p_username: n });
        panel.dataset.loaded = "1";
        panel.innerHTML = `<p class="dhead">${fameStar(20)} ${esc(n)} was the first person ever to name ${list.length === 1 ? "this film" : `these ${list.length} films`}</p>
          <div class="dlist"></div><button type="button" class="btn dmore hide">Show more</button>`;
        const grid = panel.querySelector(".dlist"), more = panel.querySelector(".dmore");
        let shown = 0;
        const page = () => {
          grid.insertAdjacentHTML("beforeend", list.slice(shown, shown + 60).map(f => `<button type="button" class="dposter" data-dfilm="${f.id}" title="${esc(f.title)}${f.year ? ` (${f.year})` : ""}">${f.poster ? `<img src="https://image.tmdb.org/t/p/w185${esc(f.poster)}" alt="${esc(f.title)}" loading="lazy">` : `<span>${esc(f.title)}</span>`}<small>${esc(f.title)}${f.year ? ` · ${f.year}` : ""}</small></button>`).join(""));
          shown = Math.min(list.length, shown + 60);
          more.classList.toggle("hide", shown >= list.length);
          more.textContent = `Show more (${list.length - shown} left)`;
        };
        more.onclick = page; page();
      }
      return;
    }
    const pv = t.closest("[data-pfav]");
    if (pv) {
      const pick = $("pfAvPick"), open = pick.classList.toggle("hide") === false;
      pv.setAttribute("aria-expanded", open); open ? sfx.flap() : sfx.close();
      return;
    }
    const pa = t.closest("[data-pa]");
    if (pa) {
      const a = +pa.dataset.pa;
      // picking the one you already have just closes the choices
      if (me && a === me.avatar) { const pick = $("pfAvPick"); if (pick) pick.classList.add("hide"); document.querySelector("[data-pfav]")?.setAttribute("aria-expanded", "false"); sfx.close(); return; }
      document.querySelectorAll("#pfAvs button").forEach(b => b.setAttribute("aria-pressed", b === pa));
      await rpc("update_my_settings", { p_avatar: a, p_country: null, p_show_country: null });
      me.avatar = a;
      const big = document.querySelector("#pfBox .pfh .av");
      if (big) big.outerHTML = avHtml(a, "av lg");
      const pick = $("pfAvPick"); if (pick) { pick.classList.add("hide"); document.querySelector("[data-pfav]")?.setAttribute("aria-expanded", "false"); }
      sfx.correct(); renderHdr(); loadBoard(); toast("Profile picture updated");
      return;
    }
    if (t.id === "showC") { await rpc("update_my_settings", { p_avatar: null, p_country: null, p_show_country: t.checked }); me.show_country = t.checked; loadBoard(); return; }
    if (t.closest("[data-copy]")) {
      const d = await rpc("export_my_data");
      try { await navigator.clipboard.writeText(JSON.stringify(d, null, 2)); toast("Your data was copied"); } catch (err) { toast("Couldn't copy. Try again."); }
      return;
    }
    if (t.closest("[data-del]")) { $("delBox").innerHTML = `<div class="confirm"><b>Delete your account?</b><p style="margin:6px 0 0">This permanently removes your account, scores, games and friends. It can't be undone.</p><div class="mact"><button class="btn" data-delx>Cancel</button><button class="btn primary" data-dely>Delete for good</button></div></div>`; return; }
    if (t.closest("[data-delx]")) { $("delBox").innerHTML = ""; return; }
    if (t.closest("[data-dely]")) { await rpc("delete_my_account"); auth.forget(); me = null; closeAll(); refreshAll(); toast("Your account has been deleted"); }
  } catch (err) { toast(err.message); }
});

/* ---------- sign up, sign in, passwords ---------- */
let mMode = "up", pickAv = 0, lastEmail = "";
$("uCountry").innerHTML = COUNTRIES.map(c => `<option>${c}</option>`).join("");
const renderAvs = () => { $("avs").innerHTML = AVS.map((a, i) => `<button type="button" aria-pressed="${i === pickAv}" data-a="${i}" style="background:${a[1]}" aria-label="Avatar ${i + 1}"><svg><use href="#${a[0]}"/></svg></button>`).join(""); };
$("avs").onclick = e => { const b = e.target.closest("button"); if (b) { pickAv = +b.dataset.a; renderAvs(); } };
const MCOPY = {
  up: ["Create your account", "Get your scores on the leaderboard.", "Create account", "Already have an account?", "Sign in"],
  in: ["Sign in", "Welcome back.", "Sign in", "New to Fidelio?", "Create account"],
  forgot: ["Forgot your password?", "We'll email you a one time code so you can sign in.", "Send code", "Remembered it?", "Sign in"],
  code: ["Enter your code", "", "Sign in", "Didn't get it?", "Send a new code"],
  reset: ["Choose a new password", "Make it at least 8 characters.", "Save password", "", ""],
  check: ["Check your email", "", "OK", "", ""],
};
function openM(m, info) {
  if (!configured) { toast("Accounts switch on once the game is connected."); return; }
  mMode = m;
  const c = MCOPY[m];
  $("mTitle").textContent = c[0]; $("mSub").textContent = c[1]; $("mGo").textContent = c[2];
  $("mSwapTxt").textContent = c[3]; $("mSwap").textContent = c[4];
  $("mSwapRow").classList.toggle("hide", !c[4]);
  $("emailRow").classList.toggle("hide", !["up", "in", "forgot"].includes(m));
  $("codeRow").classList.toggle("hide", m !== "code"); $("uCode").value = "";
  $("passRow").classList.toggle("hide", !["up", "in", "reset"].includes(m));
  $("forgotRow").classList.toggle("hide", m !== "in");
  $("stayRow").classList.toggle("hide", !["in", "up"].includes(m));
  $("uStay").checked = auth.remember;
  $("upOnly").classList.toggle("hide", m !== "up");
  $("suCancel").classList.toggle("hide", m === "check");
  $("passLbl").textContent = m === "reset" ? "New password" : "Password";
  $("uPass").autocomplete = m === "in" ? "current-password" : "new-password";
  $("uPass").placeholder = m === "in" ? "Your password" : "At least 8 characters";
  $("mInfo").classList.toggle("hide", !info);
  $("mInfo").innerHTML = info || "";
  $("uPass").value = ""; $("suErr").textContent = ""; setPwVisible(false);
  if (m === "up") { $("uName").value = ""; $("uAge").checked = false; $("uTerms").checked = false; pickAv = Math.random() * 6 | 0; renderAvs(); $("uCountry").value = guessCountry(); }
  if (lastEmail && !$("uEmail").value) $("uEmail").value = lastEmail;
  closeAll(); $("ov").classList.remove("hide");
  (m === "reset" ? $("uPass") : m === "check" ? $("mGo") : m === "code" ? $("uCode") : $("uEmail")).focus();
}
document.addEventListener("click", e => {
  if (e.target.closest("[data-su]")) openM("up");
  else if (e.target.closest("[data-si]")) openM("in");
  else if (e.target.closest("[data-resend]")) {
    auth.resendConfirmation(lastEmail).then(() => toast("We've sent the link again"), err => toast(err.message));
  }
});
$("mSwap").onclick = () => {
  if (mMode === "code") { auth.resetPassword(lastEmail).then(() => { sfx.share(); toast("We've sent a new code"); }, err => { $("suErr").textContent = err.message; }); return; }
  openM(mMode === "up" ? "in" : mMode === "in" ? "up" : "in");
};
$("uCode").addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, ""); });
$("forgotBtn").onclick = () => openM("forgot");
$("suCancel").onclick = () => { sfx.close(); closeAll(); };
$("suForm").onsubmit = async e => {
  e.preventDefault();
  const err = $("suErr"), go = $("mGo");
  const em = $("uEmail").value.trim().toLowerCase(), pw = $("uPass").value;
  err.textContent = "";
  if (mMode === "check") { closeAll(); return; }
  if (["up", "in", "forgot"].includes(mMode) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { err.textContent = "Please enter a valid email address."; return; }
  if (["up", "reset"].includes(mMode) && pw.length < 8) { err.textContent = "Your password needs at least 8 characters."; return; }
  if (mMode === "in" && !pw) { err.textContent = "Please enter your password."; return; }
  lastEmail = em || lastEmail;
  go.disabled = true;
  try {
    if (mMode === "in") {
      auth.setRemember($("uStay").checked);
      await auth.signIn(em, pw);
      closeAll(); await afterSignIn(); toast(`Welcome back, ${me ? me.username : ""}`);
    } else if (mMode === "forgot") {
      await auth.resetPassword(em);
      openM("code", `If there's an account for <b>${esc(em)}</b>, we've emailed it a one time code. It works once and runs out after an hour.`);
    } else if (mMode === "code") {
      const code = $("uCode").value.trim();
      if (!/^\d{6,10}$/.test(code)) throw new Error("Enter the code from the email.");
      auth.setRemember(true);
      try { await auth.verifyRecovery(lastEmail, code); }
      catch (x) { throw new Error(/expired|invalid/i.test(x.message) ? "That code is wrong or has run out. Check it or send a new one." : x.message); }
      await afterSignIn();
      openM("reset", `You're signed in${me ? ` as <b>${esc(me.username)}</b>` : ""}. Choose a new password now, or press Cancel to keep your old one.`);
    } else if (mMode === "reset") {
      await auth.updatePassword(pw);
      closeAll(); toast("Your password has been changed");
    } else if (mMode === "up") {
      const n = $("uName").value.trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) throw new Error("Usernames need 3 to 16 letters, numbers or underscores.");
      if (!$("uAge").checked) throw new Error("You need to be 13 or older to create an account. You can still play as a guest.");
      if (!$("uTerms").checked) throw new Error("Please agree to the Terms of use to create an account.");
      if (!(await rpc("username_available", { p_username: n }))) throw new Error("That username is taken or not allowed. Please try another.");
      auth.setRemember($("uStay").checked);
      const r = await auth.signUp(em, pw, { username: n, avatar: pickAv, country: $("uCountry").value, age_ok: true });
      if (r.signedIn) { closeAll(); await afterSignIn(); toast(`Welcome to Fidelio, ${n}`); }
      else openM("check", `We've sent a confirmation link to <b>${esc(em)}</b>. Click it to finish creating your account.${local.get("pending", null) ? " Your last score will be saved when you do." : ""}<br><button type="button" class="link" data-resend style="padding:0;min-height:32px">Didn't get it? Send again</button>`);
    }
  } catch (ex) {
    err.textContent = ex.message;
    if (/confirm your email/i.test(ex.message)) err.innerHTML = `${esc(ex.message)} <button type="button" class="link" data-resend style="padding:0;min-height:0">Send the link again</button>`;
  } finally { go.disabled = false; }
};

async function afterSignIn() {
  // offline: keep using the profile saved last time, so offline games go to the right account
  try { me = await rpc("my_profile"); if (me) local.set("me_cache", me); }
  catch (e) { me = isNetErr(e) ? local.get("me_cache", null) : null; }
  if (me && me.banned) { toast("This account has been suspended."); }
  refreshAll();
  setTimeout(checkStreakLoss, 900);
  if (me) { await claimPending(); if (!$("end").classList.contains("hide")) renderCta(); syncOffline(); }
}
function refreshAll() { renderHdr(); loadBoard(); loadDaily(); loadPacks(); loadFriends(); pollDuels(); if (pending && !$("end").classList.contains("hide")) renderCta(); }
auth.onChange(signed => { if (!signed && me) { me = null; refreshAll(); } });
setInterval(() => { if (me && document.visibilityState === "visible") loadFriends(); }, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (me) loadFriends();
  if (daily && Date.now() > daily.endsAt) loadDaily(); // a new day has started since the page was last open
  if (packs && !packs.free && Date.now() > packs.freeAt) loadPacks();
});

/* ---------- legal pages ---------- */
const CONTACT = `<p>Owner: Sam<br>Email: <a href="mailto:sambasseghi@yahoo.com">sambasseghi@yahoo.com</a></p>`;
const LEGAL = {
  terms: `<h1>Terms of use</h1><p style="color:var(--mute)">Last updated 5 December 2026</p>
<h2>1. About Fidelio</h2><p>Fidelio is a free online game where you name as many films as you can before the timer runs out. It is run by the owner named at the end of these terms. By using Fidelio you agree to these terms.</p>
<h2>2. Who can use Fidelio</h2><p>Anyone can play as a guest. You must be 13 or older to create an account.</p>
<h2>3. Your account</h2><p>Keep your password safe and don't share your account. You're responsible for what happens on it. You can delete your account at any time from your profile.</p>
<h2>4. Usernames and behaviour</h2><p>Usernames must not be offensive, hateful, sexual, or pretend to be someone else. Don't cheat, use bots or scripts, fake scores, or try to break or overload the site. You can report a player from their profile.</p>
<h2>5. Scores and leaderboards</h2><p>We may remove scores that look fake, reset leaderboards, or change how scoring works to keep the game fair.</p>
<h2>6. Our rights</h2><p>We can rename or remove usernames, delete scores, or suspend accounts if they break these terms. We may change, pause or stop Fidelio at any time.</p>
<h2>7. Film data</h2><p>Film information comes from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Film titles and other film material belong to their owners.</p>
<h2>8. Liability</h2><p>Fidelio is provided free and as it is. We try to keep it working and accurate but can't promise it will always be available or error free. Nothing in these terms limits rights you have by law.</p>
<h2>9. Changes</h2><p>We may update these terms. If the changes are important we'll tell account holders before they apply.</p>
<h2>10. Law</h2><p>These terms are governed by the law of England and Wales.</p>
<h2>11. Contact</h2>${CONTACT}`,
  privacy: `<h1>Privacy policy</h1><p style="color:var(--mute)">Last updated 5 December 2026</p>
<h2>Who we are</h2><p>Fidelio is run by the owner named below, who is responsible for your personal data.</p>
<h2>Playing as a guest</h2><p>If you play without an account, we save your game, meaning the answers you type and your score, so the server can check your answers. It isn't linked to you and we delete it after two days. If you create an account within a day of playing, we can add that game to your account.</p>
<h2>What we collect if you make an account</h2><ul><li>Your email address and a securely scrambled version of your password</li><li>Your username, avatar and country</li><li>Your games, scores and the films you named</li><li>Your friends and friend requests</li><li>Reports you send about other players</li><li>When you agreed to our terms</li></ul><p>We don't ask for your name, birthday or exact location, and we never sell your data.</p>
<h2>Why we use it</h2><ul><li>To run your account and the game. The legal basis is that it's needed to provide the service you asked for.</li><li>To keep the game fair and safe, such as stopping cheating and offensive usernames. The legal basis is our legitimate interest in running a fair game.</li></ul>
<h2>Who can see it</h2><p>Your username, avatar and scores appear on leaderboards. Your country is hidden from other players unless you choose to show it, though friends can always see it. Friends can see your stats and leaderboard places. Your email is never shown to other players.</p>
<h2>Who we share it with</h2><p>Only the companies that run the site for us: Supabase, which stores the database and accounts, and Vercel, which hosts the website. Like most websites, they may process technical details such as IP addresses to keep the service running and secure. Where data is handled outside the UK, they use approved legal safeguards.</p>
<h2>How long we keep it</h2><p>We keep your data while your account exists. When you delete your account, we delete your account, games, scores and friends straight away, apart from anything we must keep by law.</p>
<h2>Your rights</h2><p>You can ask to see, correct, delete or move your data, or object to how we use it. You can copy your data or delete your account from your profile at any time. For anything else, contact us using the details below.</p>
<h2>Children</h2><p>You must be 13 or older to make an account. We design Fidelio with young players in mind and keep the most private settings on by default.</p>
<h2>Security</h2><p>We use secure connections and never store passwords in plain text. If a data breach puts you at risk, we'll tell you and the Information Commissioner's Office.</p>
<h2>Complaints</h2><p>If you're unhappy with how we use your data, please contact us first. You can also complain to the Information Commissioner's Office at ico.org.uk.</p>
<h2>Contact</h2>${CONTACT}`,
  cookies: `<h1>Cookies</h1><p style="color:var(--mute)">Last updated 5 December 2026</p>
<h2>What we store on your device</h2><p>Fidelio only stores what it needs to work:</p><ul><li>Keeping you signed in</li><li>Remembering a guest game for a day so it can be added to a new account</li></ul><p>These are essential, so we don't need to ask first.</p>
<h2>What we don't use</h2><p>We don't use advertising cookies, tracking cookies or third party analytics.</p>
<h2>Changes</h2><p>If we ever add advertising, we will ask for your permission first and update this page.</p>`,
};
const openLegal = k => { if (!LEGAL[k]) return; closeAll(); clearInterval(tick); if (game) game.over = true; $("legalBody").innerHTML = LEGAL[k]; show("legal"); window.scrollTo(0, 0); };
document.addEventListener("click", e => {
  const a = e.target.closest("[data-legal]");
  if (a) { e.preventDefault(); try { history.pushState(null, "", "#" + a.dataset.legal); } catch (x) {} openLegal(a.dataset.legal); }
});
$("legalBack").onclick = () => { sfx.home(); try { history.replaceState(null, "", location.pathname + location.search); } catch (x) {} show("home"); loadBoard(); };
window.addEventListener("hashchange", () => { const k = location.hash.slice(1); if (LEGAL[k]) openLegal(k); });

/* ---------- start up ---------- */
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("/sw.js").catch(() => {});
offPill();
(async () => {
  $("setup").classList.toggle("hide", configured);
  renderTimes(); renderHdr();
  const redirect = configured ? auth.readRedirect() : null;
  if (configured && auth.signedIn) await afterSignIn(); else { loadBoard(); loadDaily(); loadPacks(); }
  loadIndex();
  if (redirect && redirect.error) toast(redirect.error);
  else if (redirect && redirect.type === "recovery") openM("reset");
  else if (redirect && redirect.type === "signup") toast(`Your email is confirmed. Welcome to Fidelio${me ? ", " + me.username : ""}!`);
  const k = location.hash.slice(1);
  if (LEGAL[k]) openLegal(k);
})();


/* ---------- play with friends ----------
   Rooms hold up to 6 players. The host picks the mode and timer and gets a short code.
   Anyone with the code can join, guests included. Signed in hosts can also invite friends.
   Head to head: everyone plays at once, films hidden until the end. Most films wins.
   Turn by turn: take turns in order. Run out of time on your turn and you're out. Last one in wins.
   The server keeps the clock and the rules. The page checks in every second or so. */
const VS_MODES = {
  race: { name: "Head to head", icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 9h9v14H5zM18 9h9v14h-9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M5 13h9M18 13h9M7.5 9l2 4M10.5 9l2 4M20.5 9l2 4M23.5 9l2 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M14.5 6.5l1.5 2 1.5-2M14.5 25.5l1.5-2 1.5 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`, blurb: "Everyone plays at the same time. Nobody sees anyone else's films until the end. Most films wins." },
  imposter: { name: "Imposter", icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 12c3-2 7-3 12-3s9 1 12 3c0 6-2.5 10-6 10-2.4 0-3.4-2-6-2s-3.6 2-6 2c-3.5 0-6-4-6-10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 14.5c1-.9 2.2-1.3 3.6-1.1M23 14.5c-1-.9-2.2-1.3-3.6-1.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 26.5c.6.4 1.3.6 2 .6s1.4-.2 2-.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="25.5" cy="6" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M24.6 5.2c.2-.6.6-.9 1-.9.6 0 1 .4 1 .9 0 .7-.9.8-.9 1.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`, blurb: "Up to 3 players are secretly imposters who don't know the film. Take turns saying one word about it, then vote on who's faking. Needs 3 or more players." },
  turns: { name: "Turn by turn", icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 11a9 9 0 0 1 15.5-2.5M24 21a9 9 0 0 1-15.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M24.5 4.5v4.6h-4.6M7.5 27.5v-4.6h4.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 12.5h6l-2.4 3.5 2.4 3.5h-6l2.4-3.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`, blurb: "Take turns naming films. Each turn has a timer. Run out of time and you're out. Last one standing wins. No repeats." },
};
// Room categories: only films in the category count.
const CATS = [
  ["Awards and box office", [["best_picture", "Best Picture winners"], ["billion", "Billion dollar box office"]]],
  ["Franchises", [["marvel", "Marvel"], ["dc", "DC"], ["franchise", "Franchise"], ["sequels", "Sequel"]]],
  ["Style", [["foreign", "Foreign films"], ["bw", "Black and white"]]],
  ["Decades", [["classic", "Classics (before 1970)"], ["decade:1970", "1970s"], ["decade:1980", "1980s"], ["decade:1990", "1990s"], ["decade:2000", "2000s"], ["decade:2010", "2010s"], ["decade:2020", "2020s"]]],
  ["Genres", ["Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "History", "Horror", "Music", "Mystery", "Romance", "Science Fiction", "Thriller", "War", "Western"].map(g => ["genre:" + g, g])],
];
const CAT_LABEL = Object.fromEntries(CATS.flatMap(([, v]) => v));
const catGroup = c => ["marvel", "dc", "franchise", "sequels"].includes(c) ? "franchise" : c === "classic" || c.startsWith("decade:") ? "era" : c.startsWith("genre:") ? "genre" : c;
const catList = c => !c || c === "any" ? [] : c.split(",");
// "Horror or Comedy · 1980s": the same kind joined by or, different kinds all apply
const catName = c => {
  const list = catList(c); if (!list.length) return "Any film";
  const groups = {}; list.forEach(x => (groups[catGroup(x)] = groups[catGroup(x)] || []).push(CAT_LABEL[x] || x));
  return Object.values(groups).map(g => g.join(" or ")).join(" · ");
};
const catOnly = c => catList(c).length > 1 ? `Only films that match ${catName(c)} count.` : `Only ${catName(c)} films count.`;
const SEAT_COLS = ["#ffd98a", "#ff8a6a", "#8fd3ff", "#b6f08a", "#e3a6ff", "#ffb35c"];
const TEAM_COLS = ["#ffc24a", "#5fd0d6"];
const teamOk = s => { const a = s.players.filter(p => p.team === 1).length, b = s.players.filter(p => p.team === 2).length; return s.players.length >= 3 && a >= 1 && b >= 1 && a <= 3 && b <= 3; };
const teamTag = s => `${s.players.filter(p => p.team === 1).length}v${s.players.filter(p => p.team === 2).length}`;
const dur = s => s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} sec` : ""}` : `${s} sec`;
const minP = s => s.mode === "imposter" ? [3, 3, 4, 6][s.imposters || 1] : s.teams ? 3 : 2;
const modeSub = s => (s.mode === "race" ? dur(s.seconds) : `${dur(s.seconds)} a turn`) + (s.mode === "imposter" ? ` · ${s.rounds} word${s.rounds > 1 ? "s" : ""} each · ${s.imposters || 1} imposter${s.imposters > 1 ? "s" : ""}` : "") + (s.category !== "any" ? ` · ${esc(catName(s.category))}` : "") + (s.teams ? ` · Teams ${teamTag(s)}` : "");
const vsLabel = (mode, s) => mode === "race" ? `Head to head · ${dur(s)}` : `${VS_MODES[mode].name} · ${dur(s)} a turn`;
const recText = (r, name) => r ? (r.wins + r.losses + r.draws ? `You ${r.wins} · ${esc(name)} ${r.losses}${r.draws ? ` · ${r.draws} draw${r.draws > 1 ? "s" : ""}` : ""}` : `You haven't played ${esc(name)} yet.`) : "";
async function showRecord(name, el) {
  if (!el) return;
  try { const r = await rpc("duel_record", { p_username: name }); el.innerHTML = recText(r, name); } catch (e) { el.textContent = ""; }
}
// Guests are recognised by a random secret kept in this browser.
const TOKEN = (() => {
  let t = local.get("guest_token", null);
  if (!t || t.length < 32) { const a = new Uint8Array(16); crypto.getRandomValues(a); t = [...a].map(x => x.toString(16).padStart(2, "0")).join(""); local.set("guest_token", t); }
  return t;
})();
const rr = (fn, args = {}) => rpc(fn, { ...args, p_token: TOKEN });
const closeX = `<div class="xwrap"><button class="xbtn" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>`;

// The friends window: host a room or join one with a code.
const vsPick = { tab: "host", mode: "race", race: 300, turns: 20, imposter: 30, rounds: 2, imposters: 1, cat: "any", invite: null, code: "", name: local.get("guest_name", "") };
function openFriendsPlay(opts = {}) {
  closeAll();
  Object.assign(vsPick, opts);
  renderFriendsPlay();
  $("vsOv").classList.remove("hide");
}
function renderFriendsPlay() {
  const box = $("vsBox"), m = vsPick.mode, s = vsPick[m];
  const presets = { race: [60, 180, 300, 600], turns: [10, 20, 30, 60], imposter: [15, 20, 30, 45] };
  const nameRow = me ? "" : `<label for="vsName">Nickname</label><input id="vsName" maxlength="16" placeholder="What should others call you?" value="${esc(vsPick.name)}" autocomplete="nickname"><p class="note" style="margin:6px 0 0">You're playing as a guest. Your nickname isn't an account. It's just what everyone in the room sees. <button type="button" class="link" data-si style="padding:0;min-height:0">Sign in</button> to use your username.</p>`;
  const host = `
    <h3>Game mode</h3>
    <div class="vsmodes">${Object.entries(VS_MODES).map(([k, v]) => `<button type="button" class="vsmode" data-mode="${k}" aria-pressed="${k === m}"><i class="vsicon">${v.icon}</i><b>${v.name}</b><span>${v.blurb}</span></button>`).join("")}</div>
    <h3>${m === "race" ? "Game length" : "Time for each turn"}</h3>
    <div class="vstimes">${presets[m].map(x => `<button type="button" data-sec="${x}" aria-pressed="${x === s}">${dur(x)}</button>`).join("")}</div>
    <div class="vscustom"><span>Custom</span>${m !== "race"
      ? `<input type="number" id="vsS" min="${m === "imposter" ? 10 : 5}" max="${m === "imposter" ? 120 : 300}" value="${s}" aria-label="Seconds per turn"><span>seconds</span>`
      : `<input type="number" id="vsM" min="0" max="60" value="${Math.floor(s / 60)}" aria-label="Minutes"><span>min</span><input type="number" id="vsS" min="0" max="59" value="${s % 60}" aria-label="Seconds"><span>sec</span>`}</div>
    ${m !== "imposter" ? `<h3>Players</h3>
    <div class="vstimes vsrounds vsteams"><button type="button" data-teams="0" aria-pressed="${!vsPick.teams}">Free for all</button><button type="button" data-teams="1" aria-pressed="${!!vsPick.teams}">Teams</button></div>` : ""}
    ${m === "imposter" ? `<h3>Rounds of words</h3>
    <div class="vstimes vsrounds">${[1, 2, 3, 4, 5].map(x => `<button type="button" data-rounds="${x}" aria-pressed="${x === vsPick.rounds}">${x}</button>`).join("")}</div>
    <p class="note" style="margin:6px 0 0">Everyone says ${vsPick.rounds === 1 ? "one word" : `${vsPick.rounds} words`} before the vote.</p>` : ""}
    ${m === "imposter" ? `<h3>Imposters</h3>
    <div class="vstimes vsrounds">${[1, 2, 3].map(x => `<button type="button" data-imps="${x}" aria-pressed="${x === vsPick.imposters}">${x}</button>`).join("")}</div>
    <p class="note" style="margin:6px 0 0">${["", "Needs 3 or more players.", "Needs 4 or more players.", "Needs 6 players."][vsPick.imposters]}</p>` : ""}
    <h3>${m === "imposter" ? "Films from" : "Category"}</h3>
    <details class="vscats" ${vsPick.catsOpen ? "open" : ""}><summary><span>${esc(catName(vsPick.cat))}</span><small>${catList(vsPick.cat).length ? `${catList(vsPick.cat).length} picked` : "Pick as many as you like"}</small></summary>
      <div class="vscatbody"><button type="button" class="vschip any" data-cat="any" aria-pressed="${vsPick.cat === "any"}">Any film</button>
      ${CATS.map(([k, v]) => `<h4>${k}</h4><div class="vschips">${v.map(([a, b]) => `<button type="button" class="vschip" data-cat="${a}" aria-pressed="${catList(vsPick.cat).includes(a)}">${b}</button>`).join("")}</div>`).join("")}</div></details>
    <p class="note" style="margin:6px 0 0">${m === "imposter" ? (vsPick.cat === "any" ? "The secret film is picked from well known films." : `The secret film will match ${esc(catName(vsPick.cat))}.`) : vsPick.cat === "any" ? "Every film counts." : esc(catOnly(vsPick.cat))}</p>
    ${nameRow}
    <p class="vserr" id="vsErr"></p>
    <div class="mact"><button class="btn" data-close>Cancel</button><button class="btn primary" id="vsCreate">${vsPick.invite ? `Create room and invite ${esc(vsPick.invite)}` : "Create room"}</button></div>`;
  const join = `
    <label for="vsCode">Room code</label>
    <input id="vsCode" class="codein" maxlength="5" placeholder="ABCDE" value="${esc(vsPick.code)}" autocomplete="off" autocapitalize="characters" spellcheck="false">
    ${nameRow}
    <p class="vserr" id="vsErr"></p>
    <div class="mact"><button class="btn" data-close>Cancel</button><button class="btn primary" id="vsJoin">Join room</button></div>`;
  box.innerHTML = `${closeX}<h2>Play with friends</h2>
    <div class="vstabs"><button type="button" data-tab="host" aria-pressed="${vsPick.tab === "host"}">Host a room</button><button type="button" data-tab="join" aria-pressed="${vsPick.tab === "join"}">Join with a code</button></div>
    <p class="note" style="margin:10px 0 0">${vsPick.tab === "host" ? (vsPick.mode === "imposter" ? `${[3, 3, 4, 6][vsPick.imposters]} to 6 players.` : "Up to 6 players.") : "Ask the host for their 5 letter room code."}</p>
    ${vsPick.tab === "host" ? host : join}`;
  if (vsPick.tab === "join") setTimeout(() => $("vsCode") && $("vsCode").focus(), 30);
}
$("vsOv").addEventListener("click", async e => {
  const t = e.target;
  if (t === $("vsOv") || t.closest("[data-close]")) { if (t.closest("[data-close]")) sfx.close(); closeAll(); return; }
  const tb = t.closest("[data-tab]"); if (tb) { sfx.flap(); vsPick.tab = tb.dataset.tab; renderFriendsPlay(); return; }
  const md = t.closest("[data-mode]"); if (md) { sfx.ticket(); vsPick.mode = md.dataset.mode; renderFriendsPlay(); return; }
  const tm = t.closest("[data-teams]"); if (tm) { sfx.ticket(); vsPick.teams = tm.dataset.teams === "1"; renderFriendsPlay(); return; }
  const cc = t.closest("[data-cat]"); if (cc) {
    sfx.ticket();
    const k = cc.dataset.cat, list = catList(vsPick.cat);
    const next = k === "any" ? [] : list.includes(k) ? list.filter(x => x !== k) : [...list, k];
    vsPick.cat = next.length ? next.join(",") : "any"; vsPick.catsOpen = true;
    const sc = $("vsBox") && $("vsBox").scrollTop; renderFriendsPlay(); if ($("vsBox") && sc != null) $("vsBox").scrollTop = sc;
    return;
  }
  const ic = t.closest("[data-imps]"); if (ic) { sfx.ticket(); vsPick.imposters = +ic.dataset.imps; renderFriendsPlay(); return; }
  const rd = t.closest("[data-rounds]"); if (rd) { sfx.ticket(); vsPick.rounds = +rd.dataset.rounds; renderFriendsPlay(); return; }
  const sc = t.closest("[data-sec]"); if (sc) { sfx.ticket(); vsPick[vsPick.mode] = +sc.dataset.sec; renderFriendsPlay(); return; }
  if (t.id === "vsCreate" || t.id === "vsJoin") {
    const name = $("vsName") ? $("vsName").value.trim() : null;
    if (!me && (!name || name.length < 2)) { $("vsErr").textContent = "Please pick a nickname of at least 2 letters."; $("vsName").focus(); return; }
    if (name) { vsPick.name = name; local.set("guest_name", name); }
    t.disabled = true;
    try {
      let r;
      if (t.id === "vsCreate") {
        r = await rr("room_create", { p_mode: vsPick.mode, p_seconds: vsPick[vsPick.mode], p_name: name, p_avatar: Math.random() * 6 | 0, p_category: vsPick.cat, p_rounds: vsPick.rounds, p_imposters: vsPick.imposters });
        if (vsPick.teams && vsPick.mode !== "imposter") { try { await rr("room_set_teams", { p_room: r.id, p_on: true }); } catch (x) {} }
        if (vsPick.invite) { try { await rr("room_invite", { p_room: r.id, p_username: vsPick.invite }); } catch (x) { toast(x.message); } }
      } else {
        const code = $("vsCode").value.trim().toUpperCase();
        if (code.length !== 5) { $("vsErr").textContent = "Room codes are 5 letters long."; t.disabled = false; return; }
        r = await rr("room_join", { p_code: code, p_name: name, p_avatar: Math.random() * 6 | 0 });
      }
      vsPick.invite = null; vsPick.code = "";
      sfx.share(); closeAll(); openRoom(r.id);
    } catch (x) { $("vsErr").textContent = x.message; t.disabled = false; }
  }
});
$("vsOv").addEventListener("toggle", e => { if (e.target.classList && e.target.classList.contains("vscats")) vsPick.catsOpen = e.target.open; }, true);
$("vsOv").addEventListener("input", e => {
  const m = vsPick.mode;
  if (e.target.id === "vsCode") { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); vsPick.code = e.target.value; return; }
  if (e.target.id === "vsName") { vsPick.name = e.target.value; return; }
  if (m === "turns" && e.target.id === "vsS") vsPick.turns = Math.max(5, Math.min(300, +e.target.value || 5));
  if (m === "imposter" && e.target.id === "vsS") vsPick.imposter = Math.max(10, Math.min(120, +e.target.value || 10));
  if (m === "race" && (e.target.id === "vsM" || e.target.id === "vsS")) vsPick.race = Math.max(30, Math.min(3600, (+($("vsM").value || 0)) * 60 + (+($("vsS").value || 0))));
  document.querySelectorAll("#vsBox [data-sec]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.sec === vsPick[m]));
});
$("vsOv").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); ($("vsCreate") || $("vsJoin")).click(); } });
$("friendsPlay").onclick = () => { sfx.join(); openFriendsPlay({ tab: "host", invite: null }); };

// Invites and getting back into a room you're already in.
let roomsT = 0, ROOMS = { invites: [], current: null }, vsSeen = new Set();
async function pollDuels() {
  clearTimeout(roomsT);
  if (me && configured) {
    try { ROOMS = await rpc("my_rooms"); } catch (e) { ROOMS = { invites: [], current: null }; }
  } else ROOMS = { invites: [], current: null };
  renderInvites();
  const busy = room || (game && !game.over);
  if (!busy) {
    const cur = ROOMS.current || (!me && local.get("room", null));
    if (cur) openRoom(cur, true);
  }
  roomsT = setTimeout(pollDuels, room ? 15000 : 4000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pollDuels(); });
function renderInvites() {
  const box = $("vsInvites"), inc = (ROOMS.invites || []);
  if (!inc.length || room || (game && !game.over)) { box.classList.add("hide"); box.innerHTML = ""; return; }
  inc.forEach(x => { if (!vsSeen.has(x.room)) { vsSeen.add(x.room); sfx.share(); } });
  box.innerHTML = inc.map(x => `<div class="vsinv">${avHtml(x.avatar)}<div><b>${esc(x.from)} invited you to play</b><span>${vsLabel(x.mode, x.seconds)} · ${x.players} in the room</span></div><button class="btn" data-dec="${x.room}">Decline</button><button class="btn primary" data-acc="${x.code}">Join</button></div>`).join("");
  box.classList.remove("hide");
}
$("vsInvites").addEventListener("click", async e => {
  const a = e.target.closest("[data-acc]"), d = e.target.closest("[data-dec]");
  try {
    if (a) { const r = await rr("room_join", { p_code: a.dataset.acc }); sfx.start(); openRoom(r.id); }
    else if (d) { await rpc("room_decline", { p_room: d.dataset.dec }); pollDuels(); }
  } catch (x) { toast(x.message); pollDuels(); }
});

/* The room screen: lobby, game and results */
let room = null;
async function openRoom(id, quiet) {
  if (room && room.id === id) return;
  closeAll();
  room = { id, st: null, off: 0, named: new Map(), busy: false, tick: 0, poll: 0, lastLog: 0, lastTurn: null, beat: null, ended: false, phase: null };
  local.set("room", id);
  const ok = await roomSync(true);
  if (!ok) { room = null; local.set("room", null); if (!quiet) toast("That room has closed"); return; }
  show("duel");
  renderInvites();
  room.tick = setInterval(roomTick, 100);
}
async function roomSync(first) {
  const d = room; if (!d) return false;
  clearTimeout(d.poll);
  let s;
  try { s = await rr("room_state", { p_room: d.id }); }
  catch (e) { if (first) return false; d.poll = setTimeout(roomSync, 2000); return true; }
  if (room !== d) return false;
  if (s.status === "closed") { if (first) return false; leaveRoom(); toast("The room was closed"); return false; }
  d.off = Date.now() - Date.parse(s.server_now);
  d.st = s;
  const phase = s.status === "lobby" ? "lobby" : s.status === "active" ? "play" : "done";
  if (phase !== d.phase) { d.phase = phase; setPhase(phase); }
  if (phase === "lobby") renderLobby();
  else if (phase === "play" && s.mode === "imposter") renderImp();
  else if (phase === "play") { renderRoomHead(); if (s.mode === "turns") renderLog(); else renderMine(); }
  else { roomEnd(); return true; }
  const myTurn = (s.mode === "turns" || (s.mode === "imposter" && s.imp && s.imp.phase === "words")) && s.turn === s.me;
  if (phase === "play" && s.mode === "imposter" && d.lastTurn !== null && !d.lastTurn && myTurn) { sfx.dup(); setTimeout(() => $("iWord") && $("iWord").focus(), 50); }
  if (phase === "play" && s.mode === "turns" && d.lastTurn !== null && d.lastTurn !== myTurn && myTurn) { sfx.dup(); $("dIn").focus(); }
  d.lastTurn = myTurn;
  d.poll = setTimeout(roomSync, phase === "lobby" ? 1500 : s.mode === "imposter" ? 900 : s.mode === "turns" ? (myTurn ? 1500 : 700) : 2000);
  return true;
}
function setPhase(p) {
  $("dLobby").classList.toggle("hide", p !== "lobby");
  const imp = room.st && room.st.mode === "imposter";
  $("dPlay").classList.toggle("hide", p !== "play" || imp);
  $("dImp").classList.toggle("hide", p !== "play" || !imp);
  if (imp) { room.impKey = ""; room.impPhase = null; }
  $("dRes").classList.toggle("hide", p !== "done");
  if (p === "play" && room.st && room.st.category !== "any" && !room.cat) {
    const d = room; rr("room_category_ids", { p_room: d.id }).then(ids => { if (room === d) d.cat = new Set(ids || []); }).catch(() => {});
  }
  if (p === "play") { $("dIn").value = ""; $("dFb").textContent = ""; $("dFb").className = "fb"; $("dChips").innerHTML = ""; room.lastLog = 0; music.set("game"); }
  else music.set("lobby");
}
const sNow = () => Date.now() - (room ? room.off : 0);
const seatCol = p => p.team && room && room.st && room.st.teams ? TEAM_COLS[p.team - 1] : SEAT_COLS[(p.seat ?? 0) % SEAT_COLS.length];

function renderLobby() {
  const s = room.st, amHost = s.host === s.me, link = `${location.origin}/#join=${s.code}`;
  const slot = p => `<li class="lslot ${p.id === s.me ? "me" : ""}" ${s.teams ? `style="--pc:${TEAM_COLS[(p.team || 1) - 1]}"` : ""}>${avHtml(p.avatar)}<b>${esc(p.name)}</b>${p.id === s.host ? `<span class="tag host">Host</span>` : ""}${p.guest ? `<span class="tag">Guest</span>` : ""}${amHost && s.teams ? `<button class="link swap" data-swap="${p.id}" aria-label="Move ${esc(p.name)} to the other team" title="Move to the other team">⇄</button>` : ""}${amHost && p.id !== s.me ? `<button class="link kick" data-kick="${p.id}" aria-label="Remove ${esc(p.name)}" title="Remove from the room">${s.teams ? "✕" : "Remove"}</button>` : ""}</li>`;
  const slots = s.teams
    ? `</ul><div class="lteams">${[1, 2].map(t => { const ps = s.players.filter(p => p.team === t); return `<div class="lteam" style="--pc:${TEAM_COLS[t - 1]}"><h4>Team ${t} <small>${ps.length} of 3</small></h4><ul class="lslots">${ps.map(slot).join("") || `<li class="lslot empty"><span class="av ghost"></span><span>No one yet</span></li>`}</ul></div>`; }).join("")}</div><ul class="lslots hide">`
    : s.players.map(slot).join("") + Array.from({ length: Math.max(0, 6 - s.players.length) }, () => `<li class="lslot empty"><span class="av ghost"></span><span>Waiting for a player</span></li>`).join("");
  const teamPick = s.mode !== "imposter" && amHost ? `<h3>Players</h3><div class="vstimes vsrounds vsteams"><button type="button" data-lteams="0" aria-pressed="${!s.teams}">Free for all</button><button type="button" data-lteams="1" aria-pressed="${!!s.teams}">Teams</button></div>` : "";
  const canStart = s.players.length >= minP(s) && (!s.teams || teamOk(s));
  const waitTxt = s.players.length < minP(s) ? (s.mode === "imposter" || s.teams ? `Need ${minP(s) - s.players.length} more player${minP(s) - s.players.length > 1 ? "s" : ""}` : "Waiting for players") : "Each team needs 1 to 3 players";
  const friendsBtns = amHost && me && fr.friends && fr.friends.length
    ? `<h3>Invite friends</h3><div class="linv">${fr.friends.map(f => s.players.some(p => !p.guest && p.name === f.username) ? "" : `<button class="btn sm" data-inv="${esc(f.username)}">${avHtml(f.avatar)} ${esc(f.username)}</button>`).join("") || `<p class="note">All your friends are here.</p>`}</div>` : "";
  $("dHead").innerHTML = `<div class="dvs" style="grid-column:1/-1"><span>${VS_MODES[s.mode].name}</span><small>${modeSub(s)}</small></div>`;
  $("dLobby").innerHTML = `<div class="codecard"><span>Room code</span><b class="roomcode">${s.code}</b><div class="row"><button class="btn sm" data-copy="${s.code}">Copy code</button><button class="btn sm" data-copy="${esc(link)}">Copy invite link</button></div><p class="note">Anyone with this code can join, even without an account.</p></div>
    ${teamPick}
    ${s.mode === "imposter" && amHost ? `<h3>Imposters</h3><div class="vstimes vsrounds">${[1, 2, 3].map(x => `<button type="button" data-limps="${x}" aria-pressed="${x === s.imposters}">${x}</button>`).join("")}</div><p class="note" style="margin:6px 0 0">${["", "Needs 3 or more players.", "Needs 4 or more players.", "Needs 6 players."][s.imposters]}</p>` : ""}
    <h3>${s.teams ? `Teams <small>${teamTag(s)}</small>` : `Players <small>${s.players.length} of 6</small>`}</h3><ul class="lslots">${slots}</ul>
    ${friendsBtns}
    <p class="vserr" id="lErr"></p>
    <div class="mact">${amHost ? `<button class="btn" data-lleave>Close room</button><button class="btn primary" data-lstart ${canStart ? "" : "disabled"}>${canStart ? "Start game" : waitTxt}</button>` : `<button class="btn" data-lleave>Leave room</button><span class="vswait"><span class="dots"><i></i><i></i><i></i></span> Waiting for the host to start</span>`}</div>`;
}
$("dLobby").addEventListener("click", async e => {
  const t = e.target, s = room && room.st; if (!s) return;
  const cp = t.closest("[data-copy]");
  if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast("Copied"); } catch (x) { toast(cp.dataset.copy); } sfx.ticket(); return; }
  try {
    if (t.closest("[data-lteams]")) { sfx.ticket(); await rr("room_set_teams", { p_room: s.id, p_on: t.closest("[data-lteams]").dataset.lteams === "1" }); roomSync(); }
    else if (t.closest("[data-swap]")) { sfx.flap(); await rr("room_swap_team", { p_room: s.id, p_player: t.closest("[data-swap]").dataset.swap }); roomSync(); }
    else if (t.closest("[data-limps]")) { sfx.ticket(); await rr("room_set_imposters", { p_room: s.id, p_count: +t.closest("[data-limps]").dataset.limps }); roomSync(); }
    else if (t.closest("[data-kick]")) { await rr("room_kick", { p_room: s.id, p_player: t.closest("[data-kick]").dataset.kick }); roomSync(); }
    else if (t.closest("[data-inv]")) { const n = t.closest("[data-inv]").dataset.inv; await rr("room_invite", { p_room: s.id, p_username: n }); toast(`Invite sent to ${n}`); sfx.share(); t.closest("[data-inv]").disabled = true; }
    else if (t.closest("[data-lstart]")) { await rr("room_start", { p_room: s.id }); sfx.start(); roomSync(); }
    else if (t.closest("[data-lleave]")) { await rr("room_leave", { p_room: s.id }); sfx.stop(); leaveRoom(); }
  } catch (x) { $("lErr").textContent = x.message; }
});

function renderRoomHead() {
  const s = room.st;
  $("dHead").innerHTML = `<div class="dplayers">${s.players.map(p => `<div class="dp ${p.out ? "out" : ""} ${s.mode === "turns" && s.turn === p.id ? "turn" : ""}" style="--pc:${seatCol(p)}">${avHtml(p.avatar)}<b>${p.id === s.me ? "You" : esc(p.name)}</b><span>${p.out ? (p.left ? "Left" : "Out") : p.count == null ? "?" : p.count}</span></div>`).join("")}</div>
    <div class="dvs"><span>${VS_MODES[s.mode].name}</span><small>${modeSub(s)}</small></div>${s.teams ? teamBar(s) : ""}`;
  $("dNote").textContent = (s.category !== "any" ? catOnly(s.category) + " " : "") + (s.teams
    ? (s.mode === "race" ? "Your team shares one list. The other team's films stay hidden until the end." : "Turns swap between the teams. A team is out when all its players are out.")
    : s.mode === "turns" ? "Everyone can see the films named. You can't name one that's already been named." : "Everyone else's films stay hidden until the end.");
}
function teamBar(s) {
  const meP = s.players.find(p => p.id === s.me) || {}, tt = s.team_totals || {};
  return `<div class="dteams">${[1, 2].map(t => `<span class="${meP.team === t ? "mine" : ""}" style="--pc:${TEAM_COLS[t - 1]}">${meP.team === t ? "Your team" : `Team ${t}`}<b>${tt[t] ?? "?"}</b></span>`).join("")}</div>`;
}
function renderMine() {
  const s = room.st;
  $("dScore").innerHTML = `<b>${(s.mine || []).length}</b><span>${s.teams ? "team films" : "your films"}</span>`;
  $("dChips").innerHTML = (s.mine || []).slice().reverse().map(x => `<span class="chip">${esc(x)}</span>`).join("");
  room.named = new Map(); (s.mine || []).forEach(x => room.named.set(fkey(x), (room.named.get(fkey(x)) || 0) + 1));
}
function renderLog() {
  const s = room.st, log = s.log || [], byId = Object.fromEntries(s.players.map(p => [p.id, p]));
  const meP = byId[s.me];
  $("dScore").innerHTML = `<b>${meP ? meP.count : 0}</b><span>your films</span>`;
  if (log.length !== room.lastLog) {
    const fresh = log.length > room.lastLog && room.lastLog > 0 && log[log.length - 1].p !== s.me;
    room.lastLog = log.length;
    $("dChips").innerHTML = log.slice().reverse().map(x => { const p = byId[x.p] || {}; return `<span class="chip pc" style="--pc:${seatCol(p)}" title="${esc(p.name || "")}">${esc(x.t)}</span>`; }).join("");
    room.named = new Map(); log.forEach(x => room.named.set(fkey(x.t), (room.named.get(fkey(x.t)) || 0) + 1));
    if (fresh) sfx.correct();
  }
}
function roomTick() {
  const d = room; if (!d || !d.st || d.ended || d.phase !== "play") return;
  if (d.st.mode === "imposter") { impTick(); return; }
  const s = d.st, now = sNow(), start = Date.parse(s.started_at), meP = s.players.find(p => p.id === s.me) || {};
  const cd = $("dCount");
  if (now < start) { cd.textContent = Math.ceil((start - now) / 1000); cd.classList.remove("hide"); $("dIn").disabled = true; return; }
  if (!cd.classList.contains("hide")) { cd.classList.add("hide"); sfx.start(); $("dIn").disabled = false; $("dIn").focus(); }
  let left; const total = s.seconds * 1000, myTurn = s.mode === "turns" && s.turn === s.me;
  if (s.mode === "race") { left = Date.parse(s.ends_at) - now; $("dTurn").textContent = ""; $("dIn").disabled = !!meP.out; }
  else {
    left = Date.parse(s.turn_ends_at) - now;
    const tp = s.players.find(p => p.id === s.turn);
    $("dTurn").textContent = meP.out ? "You're out. Watch the rest play." : myTurn ? "Your turn" : `${tp ? tp.name : "Next player"}'s turn`;
    $("dTurn").className = "dturn " + (myTurn ? "me" : "them");
    $("dIn").disabled = !myTurn || meP.out;
    $("dIn").placeholder = myTurn ? "Name a film" : meP.out ? "You're out" : `Waiting for ${tp ? tp.name : "the next player"}…`;
  }
  $("dTimer").textContent = fmt(left);
  $("dBar").style.width = Math.max(0, left / total * 100) + "%";
  const secs = Math.ceil(left / 1000), warn = s.mode === "turns" ? Math.min(5, Math.ceil(s.seconds / 3)) : (WARN[Math.round(s.seconds / 60)] || Math.min(30, Math.ceil(s.seconds / 6)));
  const low = S.countdown && left > 0 && secs <= warn && (s.mode === "race" || myTurn);
  $("dTimer").classList.toggle("low", low);
  music.setDuck(low);
  if (low && secs !== d.beat) { d.beat = secs; sfx.pulse(secs, warn); }
  if (left < -1200 && !d.busy) roomSync();
}
async function roomSend(v, film) {
  const d = room; if (!d || d.ended || d.busy) return;
  d.busy = true;
  let r;
  try { r = await rr("room_guess", { p_room: d.id, p_guess: v, p_film: film || null }); } catch (e) { d.busy = false; return; }
  d.busy = false;
  if (room !== d) return;
  const fb = $("dFb");
  if (r.status === "ok") {
    if ($("dIn").value === v) $("dIn").value = "";
    fb.textContent = `✓ ${r.title}`; fb.className = "fb ok"; sfx.correct();
    d.named.set(fkey(r.title), (d.named.get(fkey(r.title)) || 0) + 1);
    if (d.st.mode === "race") { d.st.mine = [...(d.st.mine || []), r.title]; renderMine(); }
    roomSync();
  } else if (r.status === "dup") { fb.textContent = `You already named ${r.title}`; fb.className = "fb dup"; sfx.dup(); }
  else if (r.status === "taken") { fb.textContent = r.mine ? `You already named ${r.title}` : `${r.by} already named ${r.title}`; fb.className = "fb no"; sfx.wrong(); }
  else if (r.status === "none") { fb.textContent = `"${v.trim()}" isn't on our film list`; fb.className = "fb no"; sfx.wrong(); $("dIn").value = ""; }
  else if (r.status === "teamdup") { fb.textContent = `${r.by} already named ${r.title} for your team`; fb.className = "fb dup"; sfx.dup(); $("dIn").value = ""; }
  else if (r.status === "notcat") { fb.textContent = catList(d.st.category).length > 1 ? `${r.title} doesn't match ${catName(d.st.category)}` : `${r.title} isn't one of the ${catName(d.st.category)} films`; fb.className = "fb no"; sfx.wrong(); $("dIn").value = ""; }
  else if (r.status === "over" || r.status === "out") roomSync();
}
let dAutoT = 0;
$("dIn").addEventListener("input", () => {
  clearTimeout(dAutoT);
  const d = room, v = $("dIn").value;
  if (!d || !d.st || !v.trim() || !FIDX || d.phase !== "play") return;
  if (d.st.mode === "turns" && d.st.turn !== d.st.me) return;
  const e = FIDX.get(fkey(v)); if (!e) return;
  let ids = filmsFor(fkey(v));
  if (d.st.category !== "any") ids = d.cat ? ids.filter(x => d.cat.has(x)) : []; // not in the category: Enter still checks it
  const done = d.named.get(fkey(FTITLE.get(e[0]) || v)) || 0, id = ids[done], wait = e[1];
  if (id == null) return; // already named every film with this name: they may be typing a sequel
  if (wait) dAutoT = setTimeout(() => { if ($("dIn").value === v) roomSend(v, id); }, 450);
  else roomSend(v, id);
});
$("dIn").addEventListener("paste", e => e.preventDefault()); // no copying and pasting answers
$("dForm").onsubmit = e => { e.preventDefault(); clearTimeout(dAutoT); const v = $("dIn").value; if (v.trim()) roomSend(v, null); };
$("dLeave").onclick = async () => {
  if (!room || room.ended) { leaveRoom(); return; }
  const b = $("dLeave");
  if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Tap again to leave"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Leave game"; }, 3000); return; }
  try { await rr("room_leave", { p_room: room.id }); } catch (e) {}
  sfx.stop(); roomSync();
};

// ---- Imposter mode ----
const MASK = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 12c3-2 7-3 12-3s9 1 12 3c0 6-2.5 10-6 10-2.4 0-3.4-2-6-2s-3.6 2-6 2c-3.5 0-6-4-6-10z" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 14.5c1-.9 2.2-1.3 3.6-1.1M23 14.5c-1-.9-2.2-1.3-3.6-1.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const impList = (s, ids) => { const n = ids.map(id => impName(s, id)); return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0] || ""; };
const impGain = (im, p) => {
  const r = im.result || {}, caught = r.caught || [], g = (r.guesses || {})[p.id];
  if (p.out || r.left) return 0;
  if ((im.imposters || []).includes(p.id)) return !caught.includes(p.id) || (g && g.correct) ? 3 : 0;
  return r.other_pts || 0;
};
const impName = (s, id) => { const p = s.players.find(x => x.id === id); return p ? (p.id === s.me ? "You" : p.name) : "Someone"; };
const impPoster = (f, big) => f && f.poster ? `<img class="ipost${big ? " big" : ""}" src="https://image.tmdb.org/t/p/${big ? "w342" : "w92"}${esc(f.poster)}" alt="Poster for ${esc(f.title)}">` : "";
function renderImpHead() {
  const s = room.st, im = s.imp;
  const alive = s.players.filter(p => !p.out);
  $("dHead").innerHTML = `<div class="dplayers">${s.players.map(p => {
    const voted = im.phase === "vote" && im.voted.includes(p.id);
    const isImp = (im.imposters || []).includes(p.id);
    return `<div class="dp ${p.out ? "out" : ""} ${im.phase === "words" && s.turn === p.id ? "turn" : ""} ${isImp ? "imp" : ""}" style="--pc:${seatCol(p)}">${avHtml(p.avatar)}<b>${p.id === s.me ? "You" : esc(p.name)}</b><span>${p.left ? "Left" : `${p.points} pt${p.points === 1 ? "" : "s"}`}</span>${voted ? `<i class="dpv" title="Voted">✓</i>` : ""}${isImp ? `<i class="dpimp" title="Imposter">${MASK}</i>` : ""}</div>`;
  }).join("")}</div>
    <div class="dvs"><span>Imposter · Round ${im.round}</span><small>${modeSub(s)}${alive.length < s.players.length ? "" : ""}</small></div>`;
}
function impWords(s) {
  const im = s.imp, words = im.words || [];
  if (!words.length) return `<p class="note iempty">No words yet.</p>`;
  const rounds = [...new Set(words.map(w => w.r))];
  return rounds.map(r => `<div class="iround">${s.rounds > 1 ? `<small>Words round ${r}</small>` : ""}<div class="iwords">${words.filter(w => w.r === r).map(w => {
    const p = s.players.find(x => x.id === w.p) || {};
    return `<span class="iw ${w.w ? "" : "miss"}" style="--pc:${seatCol(p)}"><b>${p.id === s.me ? "You" : esc(p.name || "")}</b>${w.w ? esc(w.w) : "no word"}</span>`;
  }).join("")}</div></div>`).join("");
}
function impRole(s) {
  const im = s.imp;
  return im.am_imposter
    ? `<div class="irole imp"><i class="imask">${MASK}</i><div><b>You're ${im.count > 1 ? "an" : "the"} imposter</b><span>Hint: ${esc(im.hint || "")}</span></div></div>`
    : `<div class="irole">${impPoster(im.film)}<div><b>${esc(im.film.title)}</b><span>${im.film.year || ""} · don't say it, describe it</span></div></div>`;
}
function renderImp() {
  const d = room, s = d.st, im = s.imp; if (!im) return;
  renderImpHead();
  const amHost = s.host === s.me, meP = s.players.find(p => p.id === s.me) || {};
  const key = [im.phase, im.round, (im.words || []).length, s.turn, im.voted.length, im.my_vote, s.host, s.players.filter(p => p.out).length].join("|");
  if (im.phase !== d.impPhase) {
    if (d.impPhase !== null) {
      if (im.phase === "reveal" || im.phase === "vote") sfx.flap();
      else if (im.phase === "guess") sfx.ticket();
      else if (im.phase === "tally" && im.result) { const meP = s.players.find(p => p.id === s.me) || {}; impGain(im, meP) > 0 ? sfx.correct() : sfx.wrong(); }
    }
    d.impPhase = im.phase;
  }
  if (key === d.impKey) return;
  const keepWord = $("iWord") ? $("iWord").value : "", hadFocus = document.activeElement && document.activeElement.id;
  d.impKey = key;
  const timer = `<div class="gtop"><div class="timer" id="iTimer">0:00</div><p class="dturn" id="iTurn"></p></div><div class="bar"><i id="iBar"></i></div>`;
  let h = "";
  if (im.phase === "reveal") {
    h = im.am_imposter
      ? `<div class="ireveal imp"><i class="imask big">${MASK}</i><h2>You're ${im.count > 1 ? "an" : "the"} imposter</h2><p>Everyone else knows the film. You don't. Blend in.${im.count > 1 ? ` There are ${im.count} imposters, and you don't know who the others are.` : ""}</p><div class="ihint"><small>Your hint</small><b>${esc(im.hint || "")}</b></div></div>`
      : `<div class="ireveal"><p class="note">You're not ${im.count > 1 ? `one of the ${im.count} imposters` : "the imposter"}. The film is</p>${impPoster(im.film, true)}<h2>${esc(im.film.title)}</h2><p>${im.film.year || ""}</p><p class="note">Say words that prove you know it, without giving it away to the imposter.</p></div>`;
    h += `<p class="istart">Words start in <b id="iTimer">0</b></p>`;
  } else if (im.phase === "words") {
    const myTurn = s.turn === s.me && !meP.out;
    h = impRole(s) + timer + `<form class="guess" id="iForm"><input id="iWord" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${myTurn ? "Say one word" : `Waiting for ${esc(impName(s, s.turn))}…`}" aria-label="Your word" ${myTurn ? "" : "disabled"}><button class="btn primary" ${myTurn ? "" : "disabled"}>Say it</button></form><div class="fb" id="iFb" aria-live="polite"></div>` + impWords(s);
  } else if (im.phase === "vote") {
    const others = s.players.filter(p => !p.out && p.id !== s.me);
    const alive = s.players.filter(p => !p.out).length;
    h = impRole(s) + timer + `<h3 class="ih">${im.count > 1 ? `Who are the ${im.count} imposters?` : "Who's the imposter?"}</h3>
      <div class="ivote">${others.map(p => `<button type="button" class="ivbtn" data-vote="${p.id}" aria-pressed="${im.my_vote === p.id}" style="--pc:${seatCol(p)}" ${meP.out ? "disabled" : ""}>${avHtml(p.avatar)}<b>${esc(p.name)}</b></button>`).join("")}</div>
      <p class="note" style="text-align:center">${im.count > 1 ? `You get one vote. The top ${im.count} are accused. ` : ""}${im.voted.length} of ${alive} voted${im.my_vote ? ". You can change your vote until everyone's in." : ""}</p><div class="fb" id="iFb" aria-live="polite"></div>` + impWords(s);
  } else if (im.phase === "guess") {
    const r = im.result || {}, caught = r.caught || [], g = r.guesses || {};
    const meCaught = caught.includes(s.me), myTurn = meCaught && !g[s.me];
    const waitingOn = caught.filter(id => !g[id]);
    const head = meCaught ? (caught.length > 1 ? `You and ${impList(s, caught.filter(id => id !== s.me))} were caught!` : "You were caught!")
      : `${esc(impList(s, caught))} ${caught.length > 1 ? "were imposters" : "was " + (im.count > 1 ? "an imposter" : "the imposter")}!`;
    h = `<div class="iverdict"><i class="imask">${MASK}</i><h2>${head}</h2>${impVotes(s)}</div>` + timer +
      (myTurn
        ? `<p class="ih2">Guess the film to steal the round. Get it right for 3 points.</p><form class="guess" id="iGForm"><input id="iGuess" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Which film was it?" aria-label="Film title"><button class="btn primary">Guess</button></form><div class="fb" id="iFb" aria-live="polite"></div>`
        : im.film
          ? `<div class="irole">${impPoster(im.film)}<div><b>${esc(im.film.title)}</b><span><span class="dots"><i></i><i></i><i></i></span> ${esc(impList(s, waitingOn))} ${waitingOn.length > 1 ? "are" : "is"} guessing the film</span></div></div>`
          : `<p class="ih2">Guess sent. Waiting for ${esc(impList(s, waitingOn))}.</p>`) + impWords(s);
  } else if (im.phase === "tally") {
    const r = im.result || {}, ims = im.imposters || [], caught = r.caught || [], g = r.guesses || {};
    const escaped = ims.filter(id => !caught.includes(id)), right = caught.filter(id => g[id] && g[id].correct), wrong = caught.filter(id => !(g[id] && g[id].correct));
    const one = ims.length === 1, you = ims.includes(s.me);
    let head, sub = "";
    if (r.left) { head = one ? "The imposter left" : "The imposters left"; sub = "No points this round."; }
    else if (!caught.length) { head = one ? (you ? "You got away with it!" : `${esc(impName(s, ims[0]))} got away with it!`) : `${esc(impList(s, ims))} all got away with it!`; sub = one ? "The imposter gets 3 points." : "Each imposter gets 3 points."; }
    else if (one) {
      const who = esc(impName(s, ims[0])), gg = g[ims[0]];
      if (right.length) { head = you ? "Caught, but you guessed it!" : `${who} was caught, but guessed the film!`; sub = "The imposter gets 3 points. Everyone else gets 1."; }
      else { head = you ? "Caught!" : `${who} was caught!`; sub = `${gg ? `${you ? "You" : "They"} guessed ${esc(gg.guess)}. ` : "No guess in time. "}Everyone else gets 2 points.`; }
    } else {
      head = escaped.length ? `${esc(impList(s, caught))} ${caught.length > 1 ? "were" : "was"} caught` : "All the imposters were caught!";
      const bits = [];
      if (escaped.length) bits.push(`${esc(impList(s, escaped))} got away with it for 3 points.`);
      if (right.length) bits.push(`${esc(impList(s, right))} guessed the film for 3 points.`);
      if (wrong.length) bits.push(`${esc(impList(s, wrong))} ${wrong.length > 1 ? "didn't" : "didn't"} guess it.`);
      bits.push(`Everyone else gets ${r.other_pts || 0} point${r.other_pts === 1 ? "" : "s"}.`);
      sub = bits.join(" ");
    }
    const ranked = s.players.slice().sort((a, b) => b.points - a.points);
    const gain = p => impGain(im, p);
    h = `<div class="iverdict"><i class="imask">${MASK}</i><h2>${head}</h2><p>${sub}</p></div>
      <div class="irole">${impPoster(im.film)}<div><b>${esc(im.film.title)}</b><span>The hint was: ${esc(im.hint || "")}</span></div></div>
      ${r.votes ? impVotes(s) : ""}
      <h3 class="ih">Scores after round ${im.round}</h3>
      <ol class="itally">${ranked.map(p => `<li class="${p.id === s.me ? "me" : ""}" style="--pc:${seatCol(p)}">${avHtml(p.avatar)}<b>${p.id === s.me ? "You" : esc(p.name)}${(im.imposters || []).includes(p.id) ? ` <i class="imask sm" title="Imposter">${MASK}</i>` : ""}${p.left ? ` <span class="tag">Left</span>` : ""}</b>${gain(p) ? `<em>+${gain(p)}</em>` : ""}<span>${p.points}</span></li>`).join("")}</ol>
      <div class="acts">${amHost ? `<button class="btn" data-iend>End game</button><button class="btn primary" data-inext>Next round</button>` : `<span class="vswait"><span class="dots"><i></i><i></i><i></i></span> Waiting for the host to start the next round</span>`}</div>`;
  }
  h += `<div class="gfoot"><span class="note" style="margin:0">${im.phase === "words" ? "One word each turn. No words from the title." : ""}</span><button class="btn" id="iLeave">Leave game</button></div>`;
  $("dImp").innerHTML = h;
  if ($("iWord")) { $("iWord").value = keepWord; if (hadFocus === "iWord" && !$("iWord").disabled) $("iWord").focus(); }
  if (hadFocus === "iGuess" && $("iGuess")) $("iGuess").focus();
  impTick();
}
function impVotes(s) {
  const r = s.imp.result || {}, v = r.votes || {};
  const rows = s.players.filter(p => v[p.id]).sort((a, b) => v[b.id] - v[a.id]);
  if (!rows.length) return `<p class="note">Nobody voted.</p>`;
  return `<div class="ivotes">${rows.map(p => `<span style="--pc:${seatCol(p)}">${p.id === s.me ? "You" : esc(p.name)} <b>${v[p.id]} vote${v[p.id] > 1 ? "s" : ""}</b></span>`).join("")}</div>`;
}
function impTick() {
  const d = room, s = d.st, im = s.imp; if (!im) return;
  const now = sNow(), t = $("iTimer"); if (!t) return;
  let end = null, total = s.seconds * 1000;
  if (im.phase === "reveal") { const left = Date.parse(im.phase_ends_at) - now; t.textContent = Math.max(0, Math.ceil(left / 1000)); if (left < -1200 && !d.busy) roomSync(); return; }
  if (im.phase === "words") end = Date.parse(s.turn_ends_at);
  else if (im.phase === "vote") { end = Date.parse(im.phase_ends_at); total = 60000; }
  else if (im.phase === "guess") { end = Date.parse(im.phase_ends_at); total = 45000; }
  if (!end) return;
  const left = end - now;
  t.textContent = fmt(left);
  if ($("iBar")) $("iBar").style.width = Math.max(0, Math.min(100, left / total * 100)) + "%";
  const tl = $("iTurn");
  if (tl) {
    if (im.phase === "words") { const mine = s.turn === s.me; tl.textContent = mine ? "Your turn" : `${impName(s, s.turn)}'s turn`; tl.className = "dturn " + (mine ? "me" : "them"); }
    else tl.textContent = "";
  }
  const secs = Math.ceil(left / 1000), mine = (im.phase === "words" && s.turn === s.me) || (im.phase === "guess" && im.am_imposter);
  const low = S.countdown && left > 0 && secs <= 5 && mine;
  t.classList.toggle("low", low);
  if (low && secs !== d.beat) { d.beat = secs; sfx.pulse(secs, 5); }
  if (left < -1200 && !d.busy) roomSync();
}
$("dImp").addEventListener("submit", async e => {
  e.preventDefault();
  const d = room; if (!d || d.busy) return;
  const f = e.target, fb = $("iFb");
  if (f.id === "iForm") {
    const w = $("iWord").value.trim(); if (!w) return;
    if (/\s/.test(w)) { fb.textContent = "One word only, no spaces."; fb.className = "fb no"; sfx.wrong(); return; }
    d.busy = true;
    try { const r = await rr("room_imp_word", { p_room: d.id, p_word: w }); if (r.status === "ok") { $("iWord").value = ""; sfx.correct(); } }
    catch (x) { fb.textContent = x.message; fb.className = "fb no"; sfx.wrong(); }
    d.busy = false; roomSync();
  } else if (f.id === "iGForm") {
    const g = $("iGuess").value.trim(); if (!g) return;
    d.busy = true;
    try { await rr("room_imp_guess", { p_room: d.id, p_guess: g, p_film: (FIDX && FIDX.get(fkey(g)) || [null])[0] }); }
    catch (x) { fb.textContent = x.message; fb.className = "fb no"; sfx.wrong(); }
    d.busy = false; roomSync();
  }
});
$("dImp").addEventListener("click", async e => {
  const d = room, t = e.target; if (!d || !d.st) return;
  try {
    const v = t.closest("[data-vote]");
    if (v && !v.disabled) { sfx.ticket(); document.querySelectorAll(".ivbtn").forEach(b => b.setAttribute("aria-pressed", b === v)); await rr("room_imp_vote", { p_room: d.id, p_player: v.dataset.vote }); roomSync(); return; }
    if (t.closest("[data-inext]")) { t.closest("[data-inext]").disabled = true; await rr("room_imp_next", { p_room: d.id, p_end: false }); sfx.start(); roomSync(); return; }
    if (t.closest("[data-iend]")) { t.closest("[data-iend]").disabled = true; await rr("room_imp_next", { p_room: d.id, p_end: true }); roomSync(); return; }
    if (t.id === "iLeave") {
      if (!t.dataset.sure) { t.dataset.sure = "1"; t.textContent = "Tap again to leave"; setTimeout(() => { if (t.isConnected) { delete t.dataset.sure; t.textContent = "Leave game"; } }, 3000); return; }
      try { await rr("room_leave", { p_room: d.id }); } catch (x) {}
      sfx.stop(); leaveRoom(); return;
    }
  } catch (x) { if ($("iFb")) { $("iFb").textContent = x.message; $("iFb").className = "fb no"; } else toast(x.message); }
});
function roomEnd() {
  const d = room; if (!d || d.ended) return;
  d.ended = true; clearInterval(d.tick); clearTimeout(d.poll);
  local.set("room", null);
  const s = d.st, ranked = s.players.slice().sort((a, b) => (a.place || 9) - (b.place || 9)), meP = s.players.find(p => p.id === s.me) || {};
  const winners = ranked.filter(p => p.place === 1);
  const tt = s.team_totals || {}, wt = s.teams ? [1, 2].filter(t => s.players.some(p => p.team === t && p.place === 1)) : [];
  const head = s.teams ? (wt.length > 1 ? "It's a draw!" : meP.place === 1 ? "Your team wins!" : `Team ${wt[0] || ""} wins`)
    : meP.place === 1 ? (winners.length > 1 ? "It's a tie for first!" : "You win!") : winners.length > 1 ? "It's a tie" : `${esc(winners[0] ? winners[0].name : "")} wins`;
  const medal = n => MED[n] ? `<svg class="rmedal" viewBox="0 0 24 28" style="--m:url(#${MED[n][0]})" aria-label="Place ${n}"><use href="#medal"/><text x="12" y="21.4" text-anchor="middle" font-size="9.5" font-weight="800" font-family="Inter,sans-serif" fill="${["", "#5a3d00", "#353e48", "#4a2408"][n]}">${n}</text></svg>` : `<span class="pl">${n}</span>`;
  const why = s.mode === "imposter" ? "Most points wins." : s.mode === "turns" ? (s.teams ? "Last team standing wins." : "Last one standing wins.") : "Time's up.";
  const ip = s.mode === "imposter", pts = p => `${p.points} point${p.points === 1 ? "" : "s"}`;
  const recs = s.players.filter(p => p.record).map(p => `<li>${recText(p.record, p.name)}</li>`).join("");
  $("dHead").innerHTML = `<div class="dvs" style="grid-column:1/-1"><span>${VS_MODES[s.mode].name}</span><small>${modeSub(s)}</small></div>`;
  $("dRes").innerHTML = `<div class="res"><p>${why}</p><div class="big">${head}</div><p class="dfinal">${s.teams ? `Your team named ${tt[meP.team] ?? 0} film${tt[meP.team] === 1 ? "" : "s"}. You named ${meP.count ?? 0}.` : `You came ${ordinal(meP.place || s.players.length)} with ${ip ? pts(meP) : `${meP.count ?? 0} film${meP.count === 1 ? "" : "s"}`}`}</p></div>
    ${s.teams ? `<div class="rteams">${[1, 2].map(t => `<div class="rteam ${wt.includes(t) ? "win" : ""}" style="--pc:${TEAM_COLS[t - 1]}"><span>Team ${t}${meP.team === t ? " · You" : ""}</span><b>${tt[t] ?? 0}</b><small>${s.players.filter(p => p.team === t).map(p => esc(p.id === s.me ? "You" : p.name)).join(", ")}</small></div>`).join("")}</div>` : ""}
    <ol class="ranks">${ranked.map(p => `<li class="${p.id === s.me ? "me" : ""}" style="--pc:${seatCol(p)}">${medal(p.place || 9)}${avHtml(p.avatar)}<div class="rk-n"><b>${p.id === s.me ? "You" : esc(p.name)}</b>${p.guest ? `<span class="tag">Guest</span>` : ""}${p.left ? `<span class="tag">Left</span>` : ""}${ip ? "" : `<details><summary>${p.count} film${p.count === 1 ? "" : "s"}</summary><div class="chips">${(p.films || []).map(x => `<span class="chip">${esc(x)}</span>`).join("") || `<span class="note">No films.</span>`}</div></details>`}</div><b class="rk-c">${ip ? p.points : p.count}</b></li>`).join("")}</ol>
    ${recs ? `<div class="card"><h3>Your record against friends</h3><ul class="recs">${recs}</ul></div>` : ""}
    <div class="acts">${s.host === s.me ? `<button class="btn primary" id="dAgain">Play again</button>` : ""}<button class="btn" id="dHome">Home</button></div>`;
  if (meP.place === 1) { sfx.best(); confetti(); } else sfx.stop();
  fire("fid:end", ip ? meP.points || 0 : meP.count || 0);
  const again = $("dAgain");
  if (again) again.onclick = async () => {
    again.disabled = true;
    try {
      const r = await rr("room_create", { p_mode: s.mode, p_seconds: s.seconds, p_name: meP.name, p_avatar: meP.avatar, p_category: s.category, p_rounds: s.rounds || 2, p_imposters: s.imposters || 1 });
      if (s.teams) { try { await rr("room_set_teams", { p_room: r.id, p_on: true }); } catch (x) {} }
      if (me) for (const p of s.players) if (!p.guest && p.id !== s.me) { try { await rr("room_invite", { p_room: r.id, p_username: p.name }); } catch (x) {} }
      leaveRoom(true); openRoom(r.id);
    } catch (x) { toast(x.message); again.disabled = false; }
  };
  $("dHome").onclick = () => { sfx.home(); leaveRoom(); };
}
function leaveRoom(stay) {
  if (room) { clearInterval(room.tick); clearTimeout(room.poll); }
  room = null; local.set("room", null);
  if (!stay) { show("home"); loadBoard(); pollDuels(); }
}
// links like fidelio.uk.com/#join=ABCDE open the join window
function checkJoinLink() {
  const m = location.hash.match(/^#join=([A-Za-z0-9]{5})$/);
  if (!m) return;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  openFriendsPlay({ tab: "join", code: m[1].toUpperCase() });
}
addEventListener("hashchange", checkJoinLink);
setTimeout(checkJoinLink, 600);
setTimeout(pollDuels, 1200);

// Show or hide what's typed in the password box
function setPwVisible(on) {
  $("uPass").type = on ? "text" : "password";
  $("pwEye").setAttribute("aria-pressed", on);
  $("pwEye").setAttribute("aria-label", on ? "Hide password" : "Show password");
  $("pwEye").title = on ? "Hide password" : "Show password";
}
$("pwEye").onclick = () => { setPwVisible($("uPass").type === "password"); $("uPass").focus(); };

$("lbFriends").onclick = () => { if (!me) return; sfx.flap(); friendsOnly = !friendsOnly; loadBoard(); };
