// A small client for Supabase: sign in, sign up and calling database functions.
const C = window.FIDELIO_CONFIG || {};
const KEYV = C.supabasePublishableKey || C.supabaseAnonKey || "";
export const configured = !!(C.supabaseUrl && KEYV && !/YOUR-/.test(C.supabaseUrl + KEYV));
// New Supabase keys start with sb_ and must not be sent as a Bearer token on their own.
const headers = t => {
  const h = { apikey: KEYV, "Content-Type": "application/json" };
  if (t) h.Authorization = `Bearer ${t}`;
  else if (!KEYV.startsWith("sb_")) h.Authorization = `Bearer ${KEYV}`;
  return h;
};
const base = (C.supabaseUrl || "").trim().replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/i, "");
const KEY = "fidelio_session";
const listeners = [];
let session = load();
let refreshing = null;

// "Stay signed in" keeps the session in localStorage, which lasts until you sign out.
// Without it the session lives in sessionStorage and ends when the browser is closed.
const REM = "fidelio_remember";
const remember = () => { try { return localStorage.getItem(REM) !== "0"; } catch (e) { return true; } };
function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || "null"); } catch (e) { return null; }
}
function save(s) {
  const was = !!session;
  session = s;
  try {
    localStorage.removeItem(KEY); sessionStorage.removeItem(KEY);
    if (s) (remember() ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
  } catch (e) {}
  if (was !== !!s) listeners.forEach(f => f(!!s));
}
// another tab may sign in, sign out or refresh the session
addEventListener("storage", e => {
  if (e.key !== KEY) return;
  const was = !!session;
  session = load();
  if (was !== !!session) listeners.forEach(f => f(!!session));
});
const toSession = d => ({
  access_token: d.access_token,
  refresh_token: d.refresh_token,
  expires_at: Number(d.expires_at) || Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600),
});
const here = () => location.origin + location.pathname;

const FRIENDLY = [
  [/invalid login credentials/i, "Wrong email or password."],
  [/email not confirmed/i, "Please confirm your email first. Check your inbox for the link."],
  [/user already registered/i, "There's already an account with this email. Try signing in."],
  [/database error saving new user/i, "That username isn't available. Please try another."],
  [/password should be at least/i, "Your password needs at least 8 characters."],
  // the email service hit its hourly limit: not the player's fault
  [/email rate limit|over_email_send_rate_limit/i, "We couldn't send your confirmation email just now because lots of people are signing up. Please try again in a little while."],
  [/rate limit|too many requests|security purposes/i, "Too many tries. Please wait a minute and try again."],
  [/failed to fetch|networkerror/i, "Can't reach the server. Check your connection and try again."],
];
const friendly = m => (FRIENDLY.find(([r]) => r.test(m)) || [0, m])[1];

const fresh = s => s && s.expires_at - 60 > Date.now() / 1000;
async function token(force) {
  if (!session) return null;
  if (!force && fresh(session)) return session.access_token;
  // another tab may have refreshed it already
  const stored = load();
  if (stored && stored.refresh_token !== session.refresh_token && fresh(stored)) { session = stored; return session.access_token; }
  refreshing ||= fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: headers(null),
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  }).then(async r => {
    if (r.ok) { save(toSession(await r.json())); return session.access_token; }
    // only sign out when the server says the sign in is really over
    if (r.status === 400 || r.status === 401 || r.status === 403) {
      const again = load();
      if (again && again.refresh_token !== session.refresh_token && fresh(again)) { session = again; return session.access_token; }
      save(null); return null;
    }
    return session && session.access_token; // server hiccup: keep the session and try again later
  }).catch(() => session && session.access_token).finally(() => { refreshing = null; });
  return refreshing;
}

async function req(path, { method = "GET", body, auth = true, retried = false } = {}) {
  if (!configured) throw new Error("The game isn't connected to its database yet.");
  const t = auth ? await token() : null;
  let res;
  try {
    res = await fetch(base + path, {
      method,
      headers: headers(t),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) { throw new Error(friendly(String(e.message || e))); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    // an expired session: refresh once and try again before giving up
    if (res.status === 401 && t && !retried) {
      const nt = await token(true);
      if (nt) return req(path, { method, body, auth, retried: true });
    }
    const msg = (data && (data.message || data.msg || data.error_description || data.error)) || `Something went wrong (${res.status}).`;
    const err = new Error(friendly(String(msg)));
    err.status = res.status;
    throw err;
  }
  return data;
}

export const rpc = (fn, args = {}) => req(`/rest/v1/rpc/${fn}`, { method: "POST", body: args });

export const auth = {
  get signedIn() { return !!session; },
  onChange(f) { listeners.push(f); },
  get remember() { return remember(); },
  setRemember(on) { try { localStorage.setItem(REM, on ? "1" : "0"); } catch (e) {} if (session) save(session); },
  async signUp(email, password, meta) {
    const d = await req(`/auth/v1/signup?redirect_to=${encodeURIComponent(here())}`, {
      method: "POST", auth: false, body: { email, password, data: meta },
    });
    if (d && d.access_token) { save(toSession(d)); return { signedIn: true }; }
    return { signedIn: false };
  },
  async signIn(email, password) {
    save(toSession(await req("/auth/v1/token?grant_type=password", { method: "POST", auth: false, body: { email, password } })));
  },
  async signOut() {
    try { await req("/auth/v1/logout", { method: "POST" }); } catch (e) {}
    save(null);
  },
  forget() { save(null); },
  resetPassword: email => req(`/auth/v1/recover?redirect_to=${encodeURIComponent(here())}`, { method: "POST", auth: false, body: { email } }),
  resendConfirmation: email => req(`/auth/v1/resend?redirect_to=${encodeURIComponent(here())}`, { method: "POST", auth: false, body: { type: "signup", email } }),
  // The 6 digit code from the reset email signs you straight in.
  async verifyRecovery(email, code) {
    save(toSession(await req("/auth/v1/verify", { method: "POST", auth: false, body: { type: "recovery", email, token: code } })));
  },
  updatePassword: password => req("/auth/v1/user", { method: "PUT", body: { password } }),
  // Links in Supabase emails come back with the session in the address.
  readRedirect() {
    const h = new URLSearchParams(location.hash.slice(1));
    const clear = () => { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} };
    if (h.get("access_token")) {
      save(toSession({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: h.get("expires_in"), expires_at: h.get("expires_at") }));
      clear();
      return { type: h.get("type") || "signin" };
    }
    if (h.get("error_description")) { clear(); return { error: h.get("error_description").replace(/\+/g, " ") }; }
    return null;
  },
};
