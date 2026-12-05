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

function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
function save(s) {
  session = s;
  try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch (e) {}
  listeners.forEach(f => f(!!s));
}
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
  [/rate limit|too many requests|security purposes/i, "Too many tries. Please wait a minute and try again."],
  [/failed to fetch|networkerror/i, "Can't reach the server. Check your connection and try again."],
];
const friendly = m => (FRIENDLY.find(([r]) => r.test(m)) || [0, m])[1];

async function token() {
  if (!session) return null;
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  refreshing ||= fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: headers(null),
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  }).then(async r => {
    if (!r.ok) { save(null); return null; }
    save(toSession(await r.json()));
    return session.access_token;
  }).catch(() => session && session.access_token).finally(() => { refreshing = null; });
  return refreshing;
}

async function req(path, { method = "GET", body, auth = true } = {}) {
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
    if (res.status === 401 && t) save(null);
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
