// Fidelio film sync
// Pulls the most voted films from TMDB and saves them, with every name they
// can be typed as, into the Supabase database.
//
// Runs automatically every week from GitHub Actions, or by hand with:
//   TMDB_TOKEN=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sync-films.mjs
//
// TMDB_TOKEN is the "API Read Access Token" from your TMDB API settings.

const TMDB = "https://api.themoviedb.org/3";
const { TMDB_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
// Every film with at least this many votes on TMDB is included. Lower it for more films.
const MIN_VOTES = Number(process.env.FILM_MIN_VOTES || 100);
const CONCURRENCY = 8;

// Extra names TMDB doesn't know about. [what people type, official TMDB title]
export const EXTRA_NAMES = [
  ["Seven", "Se7en"],
  ["ET", "E.T. the Extra-Terrestrial"],
  ["Avengers", "The Avengers"],
  ["Twelve Angry Men", "12 Angry Men"],
  ["Inglorious Basterds", "Inglourious Basterds"],
  ["LOTR", "The Lord of the Rings: The Fellowship of the Ring"],
  ["Monsters Inc", "Monsters, Inc."],
  ["Les Miserables", "Les Misérables"],
  ["Amelie", "Amélie"],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const words = s => s.trim().split(/\s+/).filter(Boolean).length;
const isLatin = s => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(s);

async function tmdb(path, tries = 0) {
  const res = await fetch(TMDB + path, { headers: { Authorization: `Bearer ${TMDB_TOKEN}`, accept: "application/json" } });
  if (res.status === 429 || res.status >= 500) {
    if (tries > 6) throw new Error(`TMDB kept failing on ${path}`);
    await sleep((Number(res.headers.get("retry-after")) || 2) * 1000 * (tries + 1));
    return tmdb(path, tries + 1);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`TMDB ${res.status} on ${path}: ${await res.text()}`);
  return res.json();
}

async function pool(items, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < items.length) { const n = i++; out[n] = await fn(items[n], n); }
  }));
  return out;
}

// Work out every name a film can be typed as.
// prio 1 = official title, prio 2 = other titles and short forms.
export function buildNames(films) {
  const names = [];
  const add = (film_id, name, prio) => {
    name = (name || "").replace(/\s+/g, " ").trim();
    if (name && name.length <= 200) names.push({ film_id, name, prio });
  };
  const collections = new Map();
  for (const f of films) {
    add(f.id, f.title, 1);
    if (f.original_title && f.original_title !== f.title && isLatin(f.original_title)) add(f.id, f.original_title, 2);
    for (const t of f.alt_titles || []) if (isLatin(t)) add(f.id, t, 2);
    // "Mad Max: Fury Road" can be typed as "Fury Road"; "Mission: Impossible" can't be typed as "Mission"
    if (f.title.includes(":")) {
      const [a, b] = [f.title.slice(0, f.title.indexOf(":")), f.title.slice(f.title.indexOf(":") + 1)];
      for (const part of [a, b]) if (words(part) >= 2) add(f.id, part, 2);
      // "Captain America: The First Avenger" also counts as "Captain America First Avenger"
      const bare = b.trim().replace(/^(the|a|an)\s+/i, "");
      if (bare !== b.trim() && bare) add(f.id, a.trim() + " " + bare, 2);
    }
    if (f.collection) {
      if (!collections.has(f.collection)) collections.set(f.collection, []);
      collections.get(f.collection).push(f);
    }
  }
  // Franchises: "Star Wars" counts as the first Star Wars film, "Harry Potter" as the first Harry Potter
  // film, and "Chamber of Secrets" counts without "Harry Potter and the".
  for (const [name, list] of collections) {
    const base = name.replace(/\s*[-:]?\s*(the\s+)?collection$/i, "").trim();
    if (!base) continue;
    const dated = list.filter(f => f.release_date).sort((x, y) => x.release_date.localeCompare(y.release_date));
    if (dated.length) add(dated[0].id, base, 2);
    const bareBase = base.replace(/^the\s+/i, "").toLowerCase();
    for (const f of list) {
      const t = f.title.replace(/^the\s+/i, "");
      if (t.toLowerCase().startsWith(bareBase)) {
        const rest = t.slice(bareBase.length).replace(/^\s*(and the|and|:|-|–)\s*/i, "").trim();
        if (words(rest) >= 2) add(f.id, rest, 2);
      }
    }
  }
  const byTitle = new Map();
  for (const f of [...films].sort((x, y) => y.votes - x.votes)) if (!byTitle.has(f.title)) byTitle.set(f.title, f.id);
  for (const [alias, title] of EXTRA_NAMES) if (byTitle.has(title)) add(byTitle.get(title), alias, 2);
  // one row per film and name, keeping the best prio
  const seen = new Map();
  for (const n of names) {
    const k = n.film_id + "\u0000" + n.name;
    if (!seen.has(k) || seen.get(k).prio > n.prio) seen.set(k, n);
  }
  return [...seen.values()];
}

async function supabase(table, rows, prefer, onConflict) {
  const url = `${SUPABASE_URL.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "")}/rest/v1/${table}${onConflict ? `?on_conflict=${onConflict}` : ""}`;
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        ...(SUPABASE_SERVICE_ROLE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }),
        "Content-Type": "application/json",
        Prefer: `${prefer},return=minimal`,
      },
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
    if (!res.ok) throw new Error(`Supabase ${res.status} saving ${table}: ${await res.text()}`);
  }
}

// Age rating: the UK one if there is one, otherwise the US one.
function certFor(rd) {
  for (const c of ["GB", "US"]) {
    const r = (rd?.results || []).find(x => x.iso_3166_1 === c);
    const cert = (r?.release_dates || []).map(x => (x.certification || "").trim()).find(Boolean);
    if (cert) return c === "US" ? `${cert} (US)` : cert;
  }
  return null;
}

// Other posters players can pick for a film: the best rated ones in English or with no words, the usual one first.
export function postersFor(d) {
  const ok = (d.images?.posters || []).filter(p => p.file_path && p.width >= 500 && Math.abs(p.aspect_ratio - 2 / 3) < .03)
    .sort((a, b) => (b.vote_count > 0) - (a.vote_count > 0) || b.vote_average - a.vote_average || b.vote_count - a.vote_count);
  return [...new Set([d.poster_path, ...ok.map(p => p.file_path)].filter(Boolean))].slice(0, 18);
}

async function main() {
  if (!TMDB_TOKEN || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Missing TMDB_TOKEN, SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }
  // TMDB only lets one search go 500 pages deep, so search one stretch of years at a time.
  const thisYear = new Date().getFullYear();
  const ranges = [["1874-01-01", "1929-12-31"]];
  for (let y = 1930; y <= thisYear + 1; y += y < 1970 ? 5 : 1) {
    const end = y < 1970 ? Math.min(y + 4, 1969) : y;
    ranges.push([`${y}-01-01`, `${end}-12-31`]);
  }
  console.log(`Fetching every film with at least ${MIN_VOTES} votes…`);
  const found = new Map();
  const search = (r, page) => tmdb(`/discover/movie?sort_by=vote_count.desc&include_adult=false&include_video=false&language=en-US` +
    `&vote_count.gte=${MIN_VOTES}&primary_release_date.gte=${r[0]}&primary_release_date.lte=${r[1]}&page=${page}`);
  const jobs = [];
  await pool(ranges, async r => {
    const first = await search(r, 1);
    for (const m of first?.results || []) if (!m.adult) found.set(m.id, m);
    const pages = Math.min(first?.total_pages || 1, 500);
    if (first?.total_pages > 500) console.log(`  ${r[0]} to ${r[1]} has more than 10,000 films, only the top 10,000 are kept`);
    for (let p = 2; p <= pages; p++) jobs.push([r, p]);
  });
  await pool(jobs, async ([r, page]) => {
    const d = await search(r, page);
    for (const m of d?.results || []) if (!m.adult) found.set(m.id, m);
  });
  // Brand new releases haven't had time to reach the vote minimum, so also take the
  // most popular films out in the last 150 days, as long as they're already released.
  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - 150 * 864e5).toISOString().slice(0, 10);
  let fresh = 0;
  await pool([1, 2, 3, 4, 5], async page => {
    const d = await tmdb(`/discover/movie?sort_by=popularity.desc&include_adult=false&include_video=false&language=en-US` +
      `&vote_count.gte=3&primary_release_date.gte=${since}&primary_release_date.lte=${today}&page=${page}`);
    for (const m of d?.results || []) if (!m.adult && !found.has(m.id)) { found.set(m.id, m); fresh++; }
  });
  console.log(`Added ${fresh} new releases still under the vote minimum.`);
  console.log(`Found ${found.size}. Fetching details…`);
  let done = 0;
  const films = (await pool([...found.keys()], async id => {
    const d = await tmdb(`/movie/${id}?language=en-US&append_to_response=alternative_titles,release_dates,credits,keywords,images&include_image_language=en,null`);
    if (++done % 500 === 0) console.log(`  ${done} done`);
    if (!d || d.adult || !d.title) return null;
    return {
      id: d.id,
      title: d.title,
      original_title: d.original_title,
      release_date: d.release_date || null,
      year: d.release_date ? Number(d.release_date.slice(0, 4)) : null,
      votes: d.vote_count || 0,
      poster: d.poster_path || null,
      overview: d.overview || null,
      rating: d.vote_count ? Math.round((d.vote_average || 0) * 10) / 10 : null,
      runtime: d.runtime || null,
      cert: certFor(d.release_dates),
      budget: d.budget || null,
      revenue: d.revenue || null,
      lang: d.original_language || null,
      genres: (d.genres || []).map(g => g.name).slice(0, 4),
      released: d.release_date || null,
      director: (d.credits?.crew || []).filter(c => c.job === "Director").map(c => c.name).slice(0, 2).join(" and ") || null,
      collection: d.belongs_to_collection?.name || null,
      companies: (d.production_companies || []).map(c => c.name).slice(0, 8),
      bw: (d.keywords?.keywords || []).some(k => /^black and white$/i.test(k.name)),
      posters: postersFor(d),
      alt_titles: (d.alternative_titles?.titles || [])
        .filter(t => ["GB", "US"].includes(t.iso_3166_1))
        .map(t => t.title),
    };
  })).filter(Boolean);

  const names = buildNames(films);
  console.log(`Saving ${films.length} films and ${names.length} names to Supabase…`);
  const now = new Date().toISOString();
  await supabase("films", films.map(f => ({ id: f.id, title: f.title, year: f.year, votes: f.votes, poster: f.poster, overview: f.overview, rating: f.rating, cert: f.cert, runtime: f.runtime, budget: f.budget, revenue: f.revenue, lang: f.lang, genres: f.genres, collection: f.collection, companies: f.companies, bw: f.bw, released: f.released, director: f.director, updated_at: now })), "resolution=merge-duplicates");
  // the extra posters are a nice to have, so a problem here never stops the films updating
  const withPosters = films.filter(f => f.posters.length > 1).map(f => ({ film_id: f.id, posters: f.posters }));
  try { await supabase("film_posters", withPosters, "resolution=merge-duplicates"); console.log(`Saved posters to choose from for ${withPosters.length} films.`); }
  catch (e) { console.log(`Couldn't save the extra posters: ${e.message}`); }
  await supabase("film_names", names.map(n => ({ ...n, source: "tmdb" })), "resolution=ignore-duplicates", "film_id,name");
  console.log("Updating the film index the site downloads…");
  // Right after a big save the database can be slow, so try a few times before giving up.
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${SUPABASE_URL.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "")}/rest/v1/rpc/refresh_film_index`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        ...(SUPABASE_SERVICE_ROLE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }),
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (res.ok) break;
    const why = await res.text();
    if (attempt >= 5) throw new Error(`Supabase ${res.status} refreshing the film index: ${why}`);
    console.log(`Film index refresh failed (${res.status}), trying again in a minute…`);
    await new Promise(r => setTimeout(r, 60000));
  }
  console.log("Done.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e.message || e); process.exit(1); });
}
