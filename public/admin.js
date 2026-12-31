import { configured, rpc, auth } from "./client.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const date = d => d ? new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "";
const toast = t => { const el = $("toast"); el.textContent = t; el.classList.remove("hide"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hide"), 3200); };
const REASONS = { username: "Offensive username", cheating: "Cheating or fake scores", other: "Something else" };
const act = async (fn, args, msg, then) => { try { await rpc(fn, args); if (msg) toast(msg); if (then) await then(); } catch (e) { toast(e.message); } };

async function boot() {
  ["login", "denied", "app"].forEach(id => $(id).classList.add("hide"));
  if (!configured) { $("denied").classList.remove("hide"); $("denied").querySelector("p").textContent = "Add your Supabase details to config.js first."; return; }
  if (!auth.signedIn) { $("login").classList.remove("hide"); $("out").classList.add("hide"); return; }
  $("out").classList.remove("hide");
  let me = null;
  try { me = await rpc("my_profile"); } catch (e) {}
  if (!me || !me.is_admin) { $("denied").classList.remove("hide"); return; }
  $("app").classList.remove("hide");
  loadStats();
}
$("login").onsubmit = async e => {
  e.preventDefault();
  try { await auth.signIn($("em").value.trim(), $("pw").value); boot(); } catch (err) { $("lerr").textContent = err.message; }
};
$("out").onclick = async () => { await auth.signOut(); boot(); };

/* tabs */
const loaders = { overview: loadStats, reports: loadReports, players: () => { if (!$("players").innerHTML) loadPlayers(); }, log: () => loadLog(0) };
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b));
  document.querySelectorAll("section").forEach(s => s.classList.toggle("hide", s.id !== "t-" + b.dataset.t));
  if (loaders[b.dataset.t]) loaders[b.dataset.t]();
});

/* overview */
function openTab(name) { const b = document.querySelector(`.tabs button[data-t="${name}"]`); if (b) b.click(); }
$("stats").addEventListener("click", e => {
  const c = e.target.closest("[data-go]"); if (!c) return;
  const [tab, filter] = c.dataset.go.split(":");
  if (tab === "players") { lastQ = ""; $("pq").value = ""; pFilter = filter === "all" ? null : filter; pOffset = 0; renderFilters(); openTab("players"); loadPlayers(); }
  else openTab(tab);
});
async function loadStats() {
  try {
    const s = await rpc("admin_stats");
    // the cards with somewhere to go can be clicked
    const items = [["players", "Players", "players:all"], ["new_players_7d", "New players this week", "players:new"], ["games_today", "Games today"], ["games_7d", "Games this week"], ["open_reports", "Open reports", "reports"], ["banned", "Suspended accounts", "players:banned"], ["films", "Films", "films"], ["film_names", "Film names and aliases", "films"]];
    $("stats").innerHTML = items.map(([k, l, go]) => go
      ? `<button type="button" class="stat link-stat" data-go="${go}"><b>${Number(s[k]).toLocaleString()}</b><span>${l}</span><i>View →</i></button>`
      : `<div class="stat"><b>${Number(s[k]).toLocaleString()}</b><span>${l}</span></div>`).join("");
  } catch (e) { $("stats").innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}

/* log */
const device = d => { if (!d) return "Not from the site"; const os = /iPhone/.test(d) ? "iPhone" : /iPad/.test(d) ? "iPad" : /Android/.test(d) ? "Android" : /Windows/.test(d) ? "Windows" : /Mac OS/.test(d) ? "Mac" : /Linux/.test(d) ? "Linux" : ""; const b = /Edg/.test(d) ? "Edge" : /Firefox|FxiOS/.test(d) ? "Firefox" : /Chrome|CriOS/.test(d) ? "Chrome" : /Safari/.test(d) ? "Safari" : ""; return [b, os].filter(Boolean).join(" on ") || d.slice(0, 60); };
const DID = {
  open: () => "Signed in to the admin page", made_admin: i => `<b>${esc(i.p_username)}</b> was made an admin`, not_admin: i => `<b>${esc(i.p_username)}</b> stopped being an admin`,
  set_ban: i => `${i.p_banned ? "Suspended" : "Unsuspended"} <b>${esc(i.p_username)}</b>`, rename: i => `Renamed <b>${esc(i.p_username)}</b> to <b>${esc(i.p_new)}</b>`,
  delete_scores: i => `Deleted ${i.p_mode ? `the ${esc(i.p_mode)} minute score` : "every score"} of <b>${esc(i.p_username)}</b>`, reset_board: i => `Reset the ${esc(i.p_mode)} minute leaderboard`,
  add_alias: (i, l) => `Added the answer <b>${esc(i.p_alias)}</b> to ${esc(l.film || "a film")}`, remove_alias: (i, l) => `Removed the answer <b>${esc(i.p_alias)}</b> from ${esc(l.film || "a film")}`,
  set_blocked_term: i => `Blocked the word <b>${esc(i.p_term)}</b>`, remove_blocked_term: i => `Unblocked the word <b>${esc(i.p_term)}</b>`, set_report: (i, l) => `Marked a report about <b>${esc(l.player || "a deleted player")}</b> as ${esc(i.p_status)}`,
};
async function loadLog(from) {
  try {
    const list = await rpc("admin_log_list", { p_offset: from }), html = list.map(l => `<div style="padding:10px 0;border-top:1px solid rgba(127,127,127,.25)"><div>${(DID[l.what] || (() => esc(l.what)))(l.info || {}, l)}</div><div class="mute" style="font-size:14px;margin-top:3px">${date(l.at)} · ${esc(l.who || "Database")} · ${esc(device(l.device))}</div></div>`).join("");
    if (from) $("log").insertAdjacentHTML("beforeend", html); else $("log").innerHTML = html || `<p class="mute">Nothing yet.</p>`;
    $("logmore").classList.toggle("hide", list.length < 50); $("logmore").onclick = () => loadLog(from + 50);
  } catch (e) { $("log").innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}

/* reports */
$("rstatus").onchange = loadReports;
async function loadReports() {
  const el = $("reports");
  try {
    const list = await rpc("admin_reports", { p_status: $("rstatus").value || null });
    el.innerHTML = list.length ? list.map(r => `<div class="card" data-id="${r.id}" data-user="${esc(r.reported)}">
      <div class="row" style="justify-content:space-between"><b>${esc(r.reported)} ${r.reported_banned ? `<span class="pill red">Suspended</span>` : ""}</b><span class="mute">${date(r.created_at)}</span></div>
      <p style="margin:6px 0">${esc(REASONS[r.reason] || r.reason)}${r.details ? `: <span class="mute">${esc(r.details)}</span>` : ""}</p>
      <p class="mute" style="margin:0 0 10px;font-size:13px">Reported by ${esc(r.reporter || "a deleted account")} · ${r.reports_against} report${r.reports_against == 1 ? "" : "s"} against this player in total · ${esc(r.status)}</p>
      <div class="row">${playerActions(r.reported, r.reported_banned)}${r.status === "open" ? `<button class="btn sm" data-resolve>Mark resolved</button><button class="btn sm" data-dismiss>Dismiss</button>` : `<button class="btn sm" data-reopen>Reopen</button>`}</div><div class="slot"></div></div>`).join("")
      : `<p class="mute">No reports here.</p>`;
  } catch (e) { el.innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}
$("reports").addEventListener("click", e => {
  const c = e.target.closest("[data-id]"); if (!c) return;
  const id = +c.dataset.id;
  if (e.target.closest("[data-resolve]")) act("admin_set_report", { p_id: id, p_status: "resolved" }, "Report resolved", loadReports);
  else if (e.target.closest("[data-dismiss]")) act("admin_set_report", { p_id: id, p_status: "dismissed" }, "Report dismissed", loadReports);
  else if (e.target.closest("[data-reopen]")) act("admin_set_report", { p_id: id, p_status: "open" }, "Report reopened", loadReports);
  else handlePlayerAction(e, c, loadReports);
});

/* players */
const playerActions = (u, banned) => `<button class="btn sm ${banned ? "" : "danger"}" data-ban="${banned ? 0 : 1}">${banned ? "Unsuspend" : "Suspend"}</button><button class="btn sm" data-rename>Rename</button><button class="btn sm" data-scores>Delete scores</button>`;
function handlePlayerAction(e, card, reload) {
  const u = card.dataset.user, slot = card.querySelector(".slot");
  const b = e.target.closest("[data-ban]");
  if (b) { act("admin_set_ban", { p_username: u, p_banned: b.dataset.ban === "1" }, b.dataset.ban === "1" ? `${u} is suspended` : `${u} is unsuspended`, reload); return; }
  if (e.target.closest("[data-rename]")) {
    slot.innerHTML = `<form class="confirm row" data-renameform><input placeholder="New username" aria-label="New username" required><button class="btn sm primary">Save</button><button type="button" class="btn sm" data-cancel>Cancel</button></form>`;
    slot.querySelector("input").focus();
    slot.querySelector("form").onsubmit = ev => { ev.preventDefault(); act("admin_rename", { p_username: u, p_new: slot.querySelector("input").value.trim() }, "Username changed", reload); };
    return;
  }
  if (e.target.closest("[data-scores]")) {
    slot.innerHTML = `<div class="confirm row"><span>Delete ${esc(u)}'s best score for</span><select aria-label="Round length"><option value="">every round length</option><option>1</option><option>5</option><option>10</option><option>15</option></select><button class="btn sm danger" data-doscores>Delete</button><button class="btn sm" data-cancel>Cancel</button></div>`;
    return;
  }
  if (e.target.closest("[data-doscores]")) { const v = slot.querySelector("select").value; act("admin_delete_scores", { p_username: u, p_mode: v ? +v : null }, "Scores deleted", reload); return; }
  if (e.target.closest("[data-cancel]")) slot.innerHTML = "";
}
let lastQ = "", pFilter = null, pOffset = 0;
$("pform").onsubmit = e => { e.preventDefault(); lastQ = $("pq").value.trim(); pOffset = 0; loadPlayers(); };
function renderFilters() {
  $("pfilters").innerHTML = [[null, "All players"], ["new", "New this week"], ["banned", "Suspended"]]
    .map(([k, l]) => `<button type="button" class="btn sm" data-pf="${k || ""}" aria-pressed="${pFilter === k}">${l}</button>`).join("");
}
$("pfilters").addEventListener("click", e => { const b = e.target.closest("[data-pf]"); if (!b) return; pFilter = b.dataset.pf || null; pOffset = 0; renderFilters(); loadPlayers(); });
async function loadPlayers(more) {
  const el = $("players");
  if (!more) pOffset = 0;
  try {
    const r = await rpc("admin_find_players", { p_query: lastQ, p_filter: pFilter, p_offset: pOffset });
    const list = r.players;
    const label = pFilter === "new" ? "new this week" : pFilter === "banned" ? "suspended" : "";
    const head = `<p class="mute" style="margin:4px 0 10px">${Number(r.total).toLocaleString()} player${r.total == 1 ? "" : "s"}${label ? " " + label : ""}${lastQ ? ` matching "${esc(lastQ)}"` : ""}</p>`;
    const html = list.map(p => `<div class="card" data-user="${esc(p.username)}">
      <div class="row" style="justify-content:space-between"><b>${esc(p.username)} ${p.is_admin ? `<span class="pill ok">Admin</span>` : ""} ${p.banned ? `<span class="pill red">Suspended</span>` : ""}</b><span class="mute">Joined ${date(p.created_at)}</span></div>
      <p class="mute" style="margin:4px 0 10px;font-size:13px">${esc(p.email)} · ${esc(p.country)} · ${p.games} game${p.games == 1 ? "" : "s"} · ${p.reports} report${p.reports == 1 ? "" : "s"} · Best: ${p.best ? Object.entries(p.best).map(([m, s]) => `${s} in ${m} min`).join(", ") : "none yet"}</p>
      <div class="row">${p.is_admin ? "" : playerActions(p.username, p.banned)}</div><div class="slot"></div></div>`).join("");
    const moreBtn = pOffset + list.length < r.total ? `<button class="btn" id="pmore" style="width:100%">Show more</button>` : "";
    if (more) { $("pmore")?.remove(); el.insertAdjacentHTML("beforeend", html + moreBtn); }
    else el.innerHTML = list.length ? head + html + moreBtn : head + `<p class="mute">No players here yet.</p>`;
    pOffset += list.length;
  } catch (e) { el.innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}
$("players").addEventListener("click", e => {
  if (e.target.id === "pmore") { loadPlayers(true); return; }
  const c = e.target.closest("[data-user]"); if (c) handlePlayerAction(e, c, loadPlayers);
});
renderFilters();

/* films */
$("tform").onsubmit = async e => {
  e.preventDefault();
  try {
    const r = await rpc("admin_test_guess", { p_guess: $("tq").value });
    $("tres").innerHTML = r.film_id ? `Counts as <b>${esc(r.title)}</b>${r.year ? `, ${r.year}` : ""}. TMDB id ${r.film_id}.` : `Doesn't match any film. Search for the film below to add it as an alias.`;
  } catch (err) { $("tres").textContent = err.message; }
};
let lastF = "";
$("fform").onsubmit = e => { e.preventDefault(); lastF = $("fq").value.trim(); loadFilms(); };
async function loadFilms() {
  const el = $("films");
  if (!lastF) { el.innerHTML = ""; return; }
  try {
    const list = await rpc("admin_search_films", { p_query: lastF });
    el.innerHTML = list.length ? list.map(f => `<div class="card" data-film="${f.id}">
      <div class="row" style="justify-content:space-between"><b>${esc(f.title)}${f.year ? ` <span class="mute">${f.year}</span>` : ""}</b><span class="mute">TMDB ${f.id} · ${Number(f.votes).toLocaleString()} votes</span></div>
      <div class="names">${(f.names || []).map(n => `<span class="name ${n.source === "admin" ? "admin" : ""}">${esc(n.name)}${n.source === "admin" ? ` <button class="link" data-rmalias="${esc(n.name)}" aria-label="Remove alias ${esc(n.name)}">×</button>` : ""}</span>`).join("")}</div>
      <form class="row" style="margin-top:10px" data-aliasform><input placeholder="Add an alias, like LOTR" aria-label="New alias" required><button class="btn sm primary">Add alias</button></form></div>`).join("")
      : `<p class="mute">No films match. New films arrive with the weekly TMDB sync.</p>`;
  } catch (e) { el.innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}
$("films").addEventListener("submit", e => {
  const f = e.target.closest("[data-aliasform]"); if (!f) return;
  e.preventDefault();
  const id = +f.closest("[data-film]").dataset.film;
  act("admin_add_alias", { p_film: id, p_alias: f.querySelector("input").value.trim() }, "Alias added", loadFilms);
});
$("films").addEventListener("click", e => {
  const b = e.target.closest("[data-rmalias]"); if (!b) return;
  act("admin_remove_alias", { p_film: +b.closest("[data-film]").dataset.film, p_alias: b.dataset.rmalias }, "Alias removed", loadFilms);
});

/* usernames */
const KIND = { contains: "Anywhere", exact: "Exact" };
$("nform").onsubmit = async e => {
  e.preventDefault();
  const v = $("nq").value.trim();
  if (!v) return;
  try {
    const r = await rpc("admin_check_username", { p_username: v });
    const why = [];
    if (!r.format_ok) why.push("it needs 3 to 16 letters, numbers or underscores");
    if (r.matches.length) why.push((r.matches.some(m => m.kind === "exact") ? "it's on the list: " : "it contains ") + r.matches.map(m => `<b>${esc(m.term)}</b>`).join(", "));
    $("nres").innerHTML = r.allowed ? `<b>${esc(v)}</b> is allowed${r.taken ? ", but someone already has it" : ""}.` : `<b>${esc(v)}</b> is blocked because ${why.join(" and ")}.`;
  } catch (err) { $("nres").textContent = err.message; }
};
let lastB = "";
async function loadTerms() {
  try {
    const r = await rpc("admin_blocked_terms", { p_query: lastB || null });
    $("bcount").textContent = `${r.total.toLocaleString()} words blocked${lastB ? `, showing matches for "${lastB}"` : r.total > 300 ? ", showing the first 300" : ""}.`;
    $("bterms").innerHTML = r.terms.map(t => `<tr data-term="${esc(t.term)}"><td><b>${esc(t.term)}</b></td><td><select data-kind aria-label="How to block ${esc(t.term)}"><option value="contains" ${t.kind === "contains" ? "selected" : ""}>Anywhere</option><option value="exact" ${t.kind === "exact" ? "selected" : ""}>Exact</option></select></td><td style="text-align:right"><button class="btn sm" data-rmterm>Remove</button></td></tr>`).join("") || `<tr><td colspan="3" class="mute">No words match.</td></tr>`;
  } catch (e) { $("bcount").textContent = e.message; }
}
loaders.names = loadTerms;
$("bsearch").onsubmit = e => { e.preventDefault(); lastB = $("bq").value.trim(); loadTerms(); };
$("bform").onsubmit = e => {
  e.preventDefault();
  const t = $("bterm").value.trim();
  act("admin_set_blocked_term", { p_term: t, p_kind: $("bkind").value }, `"${t}" is now blocked`, async () => { $("bterm").value = ""; await loadTerms(); });
};
$("bterms").addEventListener("change", e => {
  const s = e.target.closest("[data-kind]"); if (!s) return;
  const t = s.closest("[data-term]").dataset.term;
  act("admin_set_blocked_term", { p_term: t, p_kind: s.value }, `"${t}" now blocks ${s.value === "exact" ? "exact matches only" : "anywhere in a name"}`);
});
$("bterms").addEventListener("click", e => {
  if (!e.target.closest("[data-rmterm]")) return;
  const t = e.target.closest("[data-term]").dataset.term;
  act("admin_remove_blocked_term", { p_term: t }, `"${t}" is no longer blocked`, loadTerms);
});

/* leaderboards */
$("breset").onclick = () => {
  const m = $("bmode").value;
  $("bconfirm").innerHTML = `<div class="confirm row"><span>Really delete every best score on the ${m} minute board?</span><button class="btn sm danger" id="byes">Yes, reset it</button><button class="btn sm" id="bno">Cancel</button></div>`;
  $("bno").onclick = () => $("bconfirm").innerHTML = "";
  $("byes").onclick = () => act("admin_reset_board", { p_mode: +m }, `The ${m} minute board has been reset`, async () => { $("bconfirm").innerHTML = ""; });
};

boot();
