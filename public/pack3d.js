// The film pack, drawn in 3D: a foil wrapper with a crimped top and bottom, real reflections,
// and a top strip that peels away as it's torn. Plain WebGL, no library.
const W = 1.3, H = 2, TEAR = .875;

/* ---------- the artwork ---------- */
const artCache = new Map(); // the last two, as each is a few megabytes
// red, green and blue are velvet with metal line work. Gold is metal all over, with dark line work.
const LOOK = {
  red: { top: "#7d0b1c", mid: "#c3122b", low: "#4d0612", ray: "rgba(233,185,90,.75)", dim: "rgba(40,0,8,.38)", disc: "#2a0309", plate: "#17070a", trim: "#e9b95a", light: "#ffe3a0", dark: "#b97e26", foot: "rgba(255,226,170,.85)", name: "FILM PACK", small: "ONE FILM CARD INSIDE" },
  green: { top: "#04502f", mid: "#0a9a58", low: "#023220", ray: "rgba(240,200,104,.75)", dim: "rgba(0,28,14,.4)", disc: "#02251a", plate: "#04130d", trim: "#f0c868", light: "#ffe9ae", dark: "#b98a2c", foot: "rgba(255,236,190,.88)", name: "PREMIUM PACK", small: "BETTER ODDS INSIDE" },
  blue: { top: "#10226f", mid: "#2349d6", low: "#0a1346", ray: "rgba(240,200,104,.75)", dim: "rgba(3,8,44,.42)", disc: "#070f38", plate: "#070b20", trim: "#f0c868", light: "#ffe9ae", dark: "#b98a2c", foot: "rgba(255,236,190,.88)", name: "ROYAL PACK", small: "SILVER OR BETTER INSIDE" },
  gold: { metal: 1, top: "#b9751a", mid: "#eeb040", low: "#8a500c", ray: "rgba(255,222,140,.85)", dim: "rgba(110,58,4,.42)", disc: "#1c1005", plate: "#1a0f05", trim: "#4a2a06", light: "#fff0bd", dark: "#cf9327", foot: "rgba(62,34,4,.95)", name: "GOLD PACK", small: "GOLD OR BETTER INSIDE" },
};
// The weekly packs: three colours each and a picture in place of the star
const themed = (key, name, top, mid, low, art) => { LOOK[`theme:${key}`] = { ...LOOK.green, top, mid, low, ray: "rgba(240,200,104,.6)", dim: "rgba(0,0,0,.3)", disc: low, plate: "#0c0a0a", name, small: "THEMED FILM CARD INSIDE", art }; };
themed("christmas", "CHRISTMAS PACK", "#0b4a2c", "#a3182a", "#4a0713", "M12 1.500l5 6h-2.500l4 5H15l5 6h-6.500v3h-3v-3H4l5-6H5.500l4-5H7z");
themed("halloween", "HALLOWEEN PACK", "#2a1140", "#d4600f", "#1c0a2b", "M12 2.500A7.500 7.500 0 0 0 4.500 10v11.500L7 19.500l2.500 2 2.500-2 2.500 2 2.500-2 2.500 2V10A7.500 7.500 0 0 0 12 2.500zM9 8.500a1.500 2 0 1 0 0 4 1.500 2 0 0 0 0-4zM15 8.500a1.500 2 0 1 0 0 4 1.500 2 0 0 0 0-4z");
themed("valentine", "VALENTINE PACK", "#7d1240", "#d93a70", "#520a2a", "M12 21C5 15.500 2 12 2 8.200A5.200 5.200 0 0 1 12 5.800 5.200 5.200 0 0 1 22 8.200C22 12 19 15.500 12 21z");
themed("oscars", "AWARDS PACK", "#2a1c06", "#8a6414", "#1a1004", "M6 2.500h12v2h4V8a4.500 4.500 0 0 1-4.800 4.300A6 6 0 0 1 13.500 15v3H17v3.500H7V18h3.500v-3a6 6 0 0 1-3.700-2.700A4.500 4.500 0 0 1 2 8V4.500h4zM4 6.500V8a2.500 2.500 0 0 0 2 2.400V6.500zM20 6.500h-2v3.900A2.500 2.500 0 0 0 20 8z");
themed("scifi", "SCI-FI PACK", "#06283a", "#0f8a9c", "#041a2b", "M12 1.500c4 3 5.300 7 5.300 11.500l3.200 4v4l-5.500-2.500H9L3.500 21v-4l3.200-4c0-4.500 1.300-8.500 5.300-11.500zM12 7.500a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400z");
themed("animation", "ANIMATION PACK", "#9c3a0c", "#f0862a", "#5e1f08", "M12 2.500a9.500 9.500 0 1 0 0 19c1.700 0 2.200-1.200 1.700-2.400-.6-1.500.3-2.800 1.900-2.800h2.200a3.900 3.900 0 0 0 3.700-4C21.500 6.500 17.200 2.500 12 2.500zM7 10a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM10 5.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM15 5.800a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z");
themed("eighties", "80S PACK", "#3a0f6b", "#d12a93", "#1c0840", "M3.500 5h17A1.500 1.500 0 0 1 22 6.500v11a1.500 1.500 0 0 1-1.500 1.500h-2.300l-1.400-2.500H7.200L5.800 19H3.500A1.500 1.500 0 0 1 2 17.500v-11A1.500 1.500 0 0 1 3.500 5zM7.500 8.500a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200zM16.500 8.500a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200z");
themed("crime", "CRIME PACK", "#2b1a12", "#7a4a2a", "#170c08", "M10 2a8 8 0 1 0 4.700 14.500l5 5 2.300-2.300-5-5A8 8 0 0 0 10 2zM10 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10z");
themed("marvel", "MARVEL FILMS PACK", "#6e0a12", "#d4202a", "#3a050a", "M1.500 8C5.500 5.500 9 6.500 12 8.500 15 6.500 18.500 5.500 22.500 8c0 6.500-3 9.500-6.300 9.500-2.200 0-3-2-4.200-3-1.200 1-2 3-4.200 3C4.500 17.500 1.500 14.500 1.500 8zM5.500 10.500c.5 2 2 3 4.500 2.500-.8-1.800-2.300-2.600-4.500-2.500zM18.500 10.500c-2.200-.1-3.700.7-4.500 2.500 2.500.5 4-.5 4.500-2.500z");
themed("comedy", "COMEDY PACK", "#a86a04", "#f2b41c", "#6b3f04", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8.500 7.500a1.500 1.800 0 1 1 0 3.600 1.500 1.800 0 0 1 0-3.600zM15.500 7.500a1.500 1.800 0 1 1 0 3.600 1.500 1.800 0 0 1 0-3.600zM6 13.500h12a6 6 0 0 1-12 0z");
themed("world", "WORLD CINEMA PACK", "#063f3a", "#12806a", "#042422", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM11 4.500v6H8.200c.2-2.700 1.200-5 2.800-6zM13 4.500c1.600 1 2.600 3.300 2.800 6H13zM6.200 10.500H4.200a8 8 0 0 1 3.300-5c-.7 1.400-1.200 3.100-1.300 5zM17.800 10.500c-.1-1.900-.6-3.600-1.300-5a8 8 0 0 1 3.300 5zM4.200 13h2c.1 1.900.6 3.600 1.300 5a8 8 0 0 1-3.300-5zM8.200 13H11v6.500c-1.600-1-2.600-3.500-2.800-6.500zM13 19.500V13h2.800c-.2 3-1.200 5.500-2.800 6.500zM16.500 18c.7-1.400 1.200-3.100 1.300-5h2a8 8 0 0 1-3.300 5z");
themed("nineties", "90S PACK", "#152a6e", "#6a48d6", "#0c1440", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z");
themed("western", "WESTERN PACK", "#6b2c0c", "#c4702a", "#3d1606", "M8 5.500c1-2.300 2.500-1.500 4-.7 1.500-.8 3-1.600 4 .7l1.500 7.500c2-.3 3.700-1 5-2.200.3 4.700-4.500 7.700-10.500 7.700S1.200 15.500 1.500 10.800C2.800 12 4.500 12.700 6.500 13z");
themed("dc", "DC FILMS PACK", "#0b1e4f", "#1f5cc4", "#060f2c", "M13.500 1.500L4.500 13.500H11L9 22.500l10.500-13H13z");
themed("fantasy", "FANTASY PACK", "#1c3d10", "#5b8f24", "#0f2408", "M2.500 7l5 4.200L12 3.500l4.500 7.700 5-4.200-2 10h-15zM4.500 18.500h15V21h-15z");
themed("noir", "NOIR PACK", "#101114", "#4a4e58", "#08080a", "M14.500 2a10 10 0 1 0 7.300 14.500A9 9 0 0 1 14.500 2z");
themed("billion", "BILLION PACK", "#0a3d1c", "#22883f", "#052411", "M6 3.500h12l4.500 6.500L12 21.500 1.500 10zM8 5.500l-3 4.300h3.800zM16 5.500l-.8 4.300H19z");
themed("mystery", "MYSTERY PACK", "#22103f", "#6a35a8", "#130724", "M12 2a6.500 6.500 0 0 0-3.300 12.100L6.500 22h11l-2.200-7.900A6.500 6.500 0 0 0 12 2z");
const star = (x, cx, cy, r, light, dark) => {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, b = a + Math.PI / 5, ra = i % 2 ? r * .4 : r, rb = i % 2 ? r : r * .4;
    x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * ra, cy + Math.sin(a) * ra); x.lineTo(cx + Math.cos(b) * rb, cy + Math.sin(b) * rb); x.closePath();
    x.fillStyle = i % 2 ? light : dark; x.fill(); x.strokeStyle = x.fillStyle; x.lineWidth = 1; x.stroke();
  }
};
// A stepped cinema frame, like the front of an old picture house
const deco = (x, l, t, r, b, s) => {
  x.beginPath();
  x.moveTo(l + 2 * s, t); x.lineTo(r - 2 * s, t); x.lineTo(r - 2 * s, t + s); x.lineTo(r - s, t + s); x.lineTo(r - s, t + 2 * s); x.lineTo(r, t + 2 * s);
  x.lineTo(r, b - 2 * s); x.lineTo(r - s, b - 2 * s); x.lineTo(r - s, b - s); x.lineTo(r - 2 * s, b - s); x.lineTo(r - 2 * s, b);
  x.lineTo(l + 2 * s, b); x.lineTo(l + 2 * s, b - s); x.lineTo(l + s, b - s); x.lineTo(l + s, b - 2 * s); x.lineTo(l, b - 2 * s);
  x.lineTo(l, t + 2 * s); x.lineTo(l + s, t + 2 * s); x.lineTo(l + s, t + s); x.lineTo(l + 2 * s, t + s); x.closePath();
};
const spaced = (x, s, cx, y, gap) => { const w = [...s].map(c => x.measureText(c).width), tot = w.reduce((a, b) => a + b, 0) + gap * (s.length - 1); let p = cx - tot / 2; x.textAlign = "left"; [...s].forEach((c, i) => { x.fillText(c, p, y); p += w[i] + gap; }); };
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };

export async function packArt(kind = "red") {
  if (artCache.has(kind)) return artCache.get(kind);
  const L = LOOK[kind] || LOOK.red, base = L.metal ? "#fff" : "#000", line = L.metal ? "#222" : "#fff";
  try { await Promise.all([document.fonts.load('60px "Italiana"'), document.fonts.load('60px "Bebas Neue"')]); } catch (e) {}
  const w = 1024, h = 1576, [c, x] = mk(w, h), [m, y] = mk(w, h), cx = w / 2, cy = 690;
  // the main colour
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, L.top); g.addColorStop(.42, L.mid); g.addColorStop(1, L.low); x.fillStyle = g; x.fillRect(0, 0, w, h);
  y.fillStyle = base; y.fillRect(0, 0, w, h);
  // both canvases get the gold work, the second one says where the foil is
  const both = f => { f(x, L.trim); f(y, line); }, shiny = f => { f(x, L.metal ? L.mid : L.trim); f(y, "#fff"); }; // shiny: on the dark star and name plate
  // a sunburst from behind the star
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2, d = Math.PI / 48 * (i % 2 ? .22 : .5), R = 1300;
    x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a - d) * R, cy + Math.sin(a - d) * R); x.lineTo(cx + Math.cos(a + d) * R, cy + Math.sin(a + d) * R); x.closePath();
    x.fillStyle = i % 2 ? L.ray : L.dim; x.fill();
    if (i % 2 && !L.metal) { y.beginPath(); y.moveTo(cx, cy); y.lineTo(cx + Math.cos(a - d) * R, cy + Math.sin(a - d) * R); y.lineTo(cx + Math.cos(a + d) * R, cy + Math.sin(a + d) * R); y.closePath(); y.fillStyle = "#bbb"; y.fill(); }
  }
  // plain outside the frame
  [[x, g], [y, base]].forEach(([k, f]) => { k.save(); k.beginPath(); k.rect(0, 0, w, h); deco2(k); k.fillStyle = f; k.fill("evenodd"); k.restore(); });
  function deco2(k) { const s = 26, l = 70, t = 268, r = w - 70, b = 1408;
    k.moveTo(l + 2 * s, t); k.lineTo(r - 2 * s, t); k.lineTo(r - 2 * s, t + s); k.lineTo(r - s, t + s); k.lineTo(r - s, t + 2 * s); k.lineTo(r, t + 2 * s); k.lineTo(r, b - 2 * s); k.lineTo(r - s, b - 2 * s); k.lineTo(r - s, b - s); k.lineTo(r - 2 * s, b - s); k.lineTo(r - 2 * s, b);
    k.lineTo(l + 2 * s, b); k.lineTo(l + 2 * s, b - s); k.lineTo(l + s, b - s); k.lineTo(l + s, b - 2 * s); k.lineTo(l, b - 2 * s); k.lineTo(l, t + 2 * s); k.lineTo(l + s, t + 2 * s); k.lineTo(l + s, t + s); k.lineTo(l + 2 * s, t + s); k.closePath(); }
  both((k, f) => { k.strokeStyle = f; k.lineWidth = 9; deco(k, 70, 268, w - 70, 1408, 26); k.stroke(); k.lineWidth = 3; deco(k, 88, 286, w - 88, 1390, 26); k.stroke(); });
  // the star
  x.save(); x.shadowColor = "rgba(20,0,4,.8)"; x.shadowBlur = 50; x.shadowOffsetY = 16; x.beginPath(); x.arc(cx, cy, 250, 0, 7); x.fillStyle = L.disc; x.fill(); x.restore();
  y.beginPath(); y.arc(cx, cy, 250, 0, 7); y.fillStyle = "#000"; y.fill();
  shiny((k, f) => { k.strokeStyle = f; k.lineWidth = 10; k.beginPath(); k.arc(cx, cy, 250, 0, 7); k.stroke(); k.lineWidth = 3; k.beginPath(); k.arc(cx, cy, 266, 0, 7); k.stroke();
    k.fillStyle = f; for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; k.beginPath(); k.arc(cx + Math.cos(a) * 232, cy + Math.sin(a) * 232, 5.5, 0, 7); k.fill(); } });
  if (L.art) {
    const path = new Path2D(L.art), k = 14.5, fill = x.createLinearGradient(0, 0, 24, 24); fill.addColorStop(0, L.light); fill.addColorStop(.55, L.trim); fill.addColorStop(1, L.dark);
    [[x, fill], [y, "#fff"]].forEach(([c, f]) => { c.save(); c.translate(cx - 12 * k, cy - 12 * k); c.scale(k, k); c.fillStyle = f; c.fill(path, "evenodd"); c.restore(); });
  } else { star(x, cx, cy + 10, 206, L.light, L.dark); star(y, cx, cy + 10, 206, "#fff", "#ddd"); }
  // name plate
  const py = 1010;
  x.save(); x.shadowColor = "rgba(10,0,2,.9)"; x.shadowBlur = 40; x.shadowOffsetY = 12; x.fillStyle = L.plate; deco(x, 120, py, w - 120, py + 214, 16); x.fill(); x.restore();
  y.fillStyle = "#000"; deco(y, 120, py, w - 120, py + 214, 16); y.fill();
  shiny((k, f) => { k.strokeStyle = f; k.lineWidth = 7; deco(k, 120, py, w - 120, py + 214, 16); k.stroke(); k.fillStyle = f; k.textBaseline = "middle"; k.font = '400 158px Italiana, Georgia, serif'; spaced(k, "FIDELIO", cx, py + 114, 12); });
  both((k, f) => { k.fillStyle = f; k.textBaseline = "middle"; k.font = '400 74px "Bebas Neue", Impact, sans-serif'; spaced(k, L.name, cx, 1300, 16); const e = k.measureText(L.name).width / 2 + L.name.length * 8 + 22, n = Math.min(120, 400 - e);
    if (n > 20) { k.fillRect(cx - e - n, 1296, n, 5); k.fillRect(cx + e, 1296, n, 5); } });
  // film strip along the tear line, and small print at the foot
  x.fillStyle = L.plate; x.fillRect(0, 128, w, 64); y.fillStyle = "#000"; y.fillRect(0, 128, w, 64);
  shiny((k, f) => { k.fillStyle = f; for (let i = 0; i < 24; i++) { k.beginPath(); k.roundRect ? k.roundRect(i * 43 + 9, 145, 25, 30, 6) : k.rect(i * 43 + 9, 145, 25, 30); k.fill(); } k.fillRect(0, 121, w, 5); k.fillRect(0, 194, w, 5); });
  x.fillStyle = L.foot; x.textBaseline = "middle"; x.font = '400 34px "Bebas Neue", Impact, sans-serif'; spaced(x, L.small, cx, 1452, 7);
  // tear marks
  x.strokeStyle = L.metal ? "rgba(70,38,4,.7)" : "rgba(255,240,210,.55)"; x.lineWidth = 3; x.setLineDash([14, 10]); x.beginPath(); x.moveTo(0, 212); x.lineTo(w, 212); x.stroke();
  const art = { colour: c, mask: m }; artCache.set(kind, art); if (artCache.size > 2) artCache.delete(artCache.keys().next().value);
  return art;
}
// A small flat picture of each pack, for choosing between them
const thumbs = {};
export async function packThumb(kind) {
  if (!thumbs[kind]) { const a = await packArt(kind), [c, x] = mk(150, 231); x.imageSmoothingQuality = "high"; x.drawImage(a.colour, 0, 0, 150, 231); const s = x.createLinearGradient(0, 0, 150, 60); s.addColorStop(.1, "rgba(255,255,255,0)"); s.addColorStop(.3, "rgba(255,255,255,.34)"); s.addColorStop(.5, "rgba(255,255,255,0)"); x.fillStyle = s; x.fillRect(0, 0, 150, 231); thumbs[kind] = c.toDataURL("image/jpeg", .85); }
  return thumbs[kind];
}
let backCache = null;
// The back of a card
export async function cardBack() {
  if (backCache) return backCache;
  try { await document.fonts.load('60px "Italiana"'); } catch (e) {}
  const w = 500, h = 800, [c, x] = mk(w, h), cx = w / 2, cy = h / 2;
  const g = x.createRadialGradient(cx, cy, 20, cx, cy, 480); g.addColorStop(0, "#5e0d1b"); g.addColorStop(1, "#17060a"); x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, d = .022; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a - d) * 700, cy + Math.sin(a - d) * 700); x.lineTo(cx + Math.cos(a + d) * 700, cy + Math.sin(a + d) * 700); x.closePath(); x.fillStyle = "rgba(233,185,90,.2)"; x.fill(); }
  x.strokeStyle = "#e0b05a"; x.lineWidth = 7; deco(x, 26, 26, w - 26, h - 26, 15); x.stroke(); x.lineWidth = 2; deco(x, 40, 40, w - 40, h - 40, 15); x.stroke();
  x.beginPath(); x.arc(cx, cy, 142, 0, 7); x.fillStyle = "#1c070b"; x.fill(); x.lineWidth = 5; x.stroke();
  star(x, cx, cy + 6, 118, "#ffe0a0", "#a9711f");
  x.fillStyle = "#e9c27a"; x.textBaseline = "middle"; x.font = "400 52px Italiana, Georgia, serif"; spaced(x, "FIDELIO", cx, 118, 7); x.save(); x.translate(w, h); x.rotate(Math.PI); spaced(x, "FIDELIO", cx, 118, 7); x.restore();
  return backCache = c.toDataURL("image/jpeg", .9);
}

/* ---------- the pack ---------- */
const VERT = `
attribute vec2 a; uniform float part, side, tear, dir, fly, puff, asp, view, t; uniform vec3 rot, pos;
varying vec2 uv; varying vec3 N, T, B, P; varying float edgeD, torn;
const float W=${W.toFixed(2)}, H=${H.toFixed(2)}, TEAR=${TEAR};
float edge(float s){ return TEAR + .0055*sin(s*61.) + .0035*sin(s*143.+1.) + .003*sin(s*23.+.5); }
float tornAt(float s){ float q = dir>0. ? s : 1.-s; return smoothstep(0.,.16,tear*1.18-q); }
vec3 shape(float s, float v){
  float cr = smoothstep(.04,.24,v)*smoothstep(.04,.2,1.-v), e = abs(2.*s-1.);
  float sd = 1.-pow(e,3.2);
  float x = (s-.5)*W*(1.-.045*cr), y = (v-.5)*H;
  float z = side*(sd*cr*(.17+.05*puff) + .012*sin(s*8.+v*5.+side)*cr*sd + .006);
  if(part<.5){ float op = smoothstep(.22,0.,TEAR-v)*tornAt(s)*sin(s*3.1416); z += side*op*.085; }
  else {
    float xf = -W*.5 + tear*W, q = dir*x, d = xf-q;
    if(d>0.){ float R=.13, an=min(d/R,2.5), rest=d-an*R; q = xf - sin(an)*R - cos(an)*rest; z += (1.-cos(an))*R + sin(an)*rest; y += d*.16; x = dir*q; }
  }
  return vec3(x,y,z);
}
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}
mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
void main(){
  float s=a.x, v = part<.5 ? a.y*edge(s) : mix(edge(s),1.,a.y);
  float h=.004; vec3 p=shape(s,v), ps=shape(s+h,v)-shape(s-h,v), pv=shape(s,v+h)-shape(s,v-h);
  mat3 M = ry(rot.y)*rx(rot.x)*rz(rot.z);
  vec3 off = vec3(0.);
  if(part>.5 && fly>0.){ vec3 c=vec3(0.,.86,0.); p = rz(-dir*fly*2.6)*rx(fly*4.)*(p-c)+c; ps = rz(-dir*fly*2.6)*rx(fly*4.)*ps; pv = rz(-dir*fly*2.6)*rx(fly*4.)*pv; off=vec3(dir*fly*1.5, fly*1.5-fly*fly*2.4, fly*.9); }
  p = M*(p+off)+pos; T=normalize(M*ps); B=normalize(M*pv); N=normalize(cross(T,B))*side;
  P=p; uv=vec2(s,v); torn=tornAt(s); edgeD=(v-edge(s));
  float d=5.; float w=d-p.z; gl_Position=vec4(p.x*2.*d/(view*asp), p.y*2.*d/view, (w-5.)/4.*w, w);
}`;
const FRAG = `
precision highp float;
varying vec2 uv; varying vec3 N, T, B, P; varying float edgeD, torn;
uniform sampler2D art, mask; uniform vec3 glow; uniform float glowA, part, side, t, fade;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }
float hgt(vec2 p){
  float top=1.-p.y, nearEnd=exp(-max(min(p.y,top)-.045,0.)*9.), nearSide=exp(-min(p.x,1.-p.x)*9.);
  return ns(vec2(p.x*24.+p.y*3.,p.y*3.))*nearEnd*.75 + ns(vec2(p.x*3.,p.y*30.+p.x*8.))*nearSide*.4 + ns(p*vec2(5.,8.)+3.)*.55 + abs(ns(p*vec2(7.,9.)+20.)-.5)*.55;
}
vec3 env(vec3 r){
  float a = smoothstep(.13,.0,abs(r.x+.42+.12*r.y)) * smoothstep(-.7,.1,r.y);
  float b = smoothstep(.06,.0,abs(r.x-.62+.1*r.y)) * smoothstep(-.8,.0,r.y);
  float c = smoothstep(.35,.85,r.y);
  float d = smoothstep(.10,.0,abs(r.y+.52));
  return vec3(.13,.1,.1) + vec3(1.,.93,.84)*(a*2.1+b*1.6+c*1.0) + vec3(1.,.55,.3)*d*.5;
}
void main(){
  if(uv.y > 1.-.010*abs(fract(uv.x*30.)*2.-1.) || uv.y < .010*abs(fract(uv.x*30.)*2.-1.)) discard;
  vec3 V=vec3(0.,0.,1.), n=normalize(N); bool inside = dot(n, normalize(vec3(-P.xy,5.-P.z)))<0.; if(inside) n=-n;
  float e=.004, h0=hgt(uv); float gx=(hgt(uv+vec2(e,0.))-h0)/e, gy=(hgt(uv+vec2(0.,e))-h0)/e;
  float band=step(uv.y,.05)+step(.95,uv.y);
  gx = mix(gx*.022, sin(uv.x*300.)*.75, band); gy = mix(gy*.022, 0., band);
  n=normalize(n - T*gx*side - B*gy);
  vec3 vd=normalize(vec3(-P.xy,5.-P.z)), r=reflect(-vd,n), ev=env(r);
  float fr=pow(1.-max(dot(n,vd),0.),4.), lit=.42+.75*max(dot(n,normalize(vec3(-.4,.7,.8))),0.);
  vec2 q=vec2(side>0.?uv.x:1.-uv.x,1.-uv.y);
  vec3 c=texture2D(art,q).rgb; c=pow(c,vec3(2.2)); float m=texture2D(mask,q).r;
  vec3 holo=.5+.5*cos(6.283*(r.x*.9+r.y*.7+uv.y*.6+vec3(0.,.33,.67)));
  vec3 red=c*lit*.95 + ev*(c*.95+.045) + fr*.25;
  vec3 gold=c*(.35+lit*.3) + ev*c*1.9 + ev*holo*.10;
  vec3 col=mix(red,gold,m);
  if(inside) col=vec3(.30,.28,.28)*(ev*.9+.15);
  float g=glowA*torn*(part>.5?.22:1.);
  float dist=abs(edgeD);
  col += glow*g*exp(-dist*34.)*1.5;
  if(inside) col += glow*g*1.4;
  // a thin bright line where the foil has been cut
  col += vec3(1.)*torn*smoothstep(.004,.0,dist)*(part>.5?.25:.7);
  col=1.-exp(-col*1.45); col=pow(col,vec3(1./2.2));
  gl_FragColor=vec4(col*fade,fade);
}`;
const BV = `attribute vec2 a; uniform float asp, view; uniform vec3 pos, rot; varying vec2 q; void main(){ q=a; vec2 p=vec2((a.x-.5)*2.8, ${((TEAR - .5) * H - .03).toFixed(3)}+a.y*2.3); float c=cos(rot.z),s=sin(rot.z); p=vec2(p.x*c-p.y*s,p.x*s+p.y*c)+pos.xy; gl_Position=vec4(p.x*2./(view*asp),p.y*2./view,0.,1.); }`;
const BF = `precision highp float; varying vec2 q; uniform vec3 glow; uniform float glowA, tear, dir, t;
float h(float n){return fract(sin(n)*43758.5);} float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h(i),h(i+1.),f);}
void main(){ float x=(q.x-.5)*2.8, y=q.y*2.3; float o=x/(1.+y*.75); float l=-.62, r=-.62+1.24*tear; float ox=dir*o;
  float inside=smoothstep(l-.03,l+.05,ox)*smoothstep(r+.03,r-.05,ox);
  float a=o*9.; float ray=.45+.55*n1(a*2.+t*.7)*n1(a*3.7-t*.5+9.)*1.9;
  float f=inside*ray*exp(-y*1.7)*(1.-smoothstep(1.4,2.3,y)); gl_FragColor=vec4((glow+vec3(.25))*f*glowA*.85,0.); }`;

export async function makePack(canvas, kind = "red") {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;
  const art = await packArt(kind);
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const main = prog(VERT, FRAG), beam = prog(BV, BF);
  const grid = (nx, ny) => {
    const v = [], ix = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(i / nx, j / ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i; ix.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1); }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW); return { vb, ib, n: ix.length };
  };
  const body = grid(72, 60), strip = grid(110, 10), quad = grid(1, 1);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const used = [];
  const tex = (src, unit) => {
    if (used[unit]) gl.deleteTexture(used[unit]);
    // a power of two copy, so it stays sharp when small
    const [p, x] = mk(1024, 2048); x.drawImage(src, 0, 0, 1024, 2048);
    const tx = used[unit] = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  };
  tex(art.colour, 0); tex(art.mask, 1);
  gl.enableVertexAttribArray(0);
  // s: everything that can be animated from outside
  const s = { rx: .05, ry: 0, rz: 0, x: 0, y: 0, z: 0, tear: 0, dir: 1, fly: 0, puff: 0, glow: [1, .85, .6], glowA: 0, fade: 1, strip: 1, height: 300, float: 1, tx: 0, ty: 0 };
  let raf = 0, dead = false, px = 0, py = 0;
  const bind = g => { gl.bindBuffer(gl.ARRAY_BUFFER, g.vb); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib); };
  function frame(now) {
    if (dead) return; raf = requestAnimationFrame(frame);
    const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return;
    const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const t = now / 1000; px += (s.tx - px) * .05; py += (s.ty - py) * .05;
    const rx = s.rx + py * .1 + s.float * Math.sin(t * 1.1) * .035, ry = s.ry + px * .16 + s.float * Math.sin(t * .8) * .16, rz = s.rz + s.float * Math.sin(t * .63) * .012;
    const view = H * ch / s.height, pos = [s.x, s.y + s.float * Math.sin(t * 1.4) * .018, s.z];
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(main.p); let u = main.u;
    gl.uniform1i(u.art, 0); gl.uniform1i(u.mask, 1); gl.uniform1f(u.asp, cw / ch); gl.uniform1f(u.view, view); gl.uniform3f(u.rot, rx, ry, rz); gl.uniform3fv(u.pos, pos);
    gl.uniform1f(u.tear, s.tear); gl.uniform1f(u.dir, s.dir); gl.uniform1f(u.puff, s.puff); gl.uniform1f(u.t, t); gl.uniform3fv(u.glow, s.glow); gl.uniform1f(u.glowA, s.glowA);
    for (const [part, g] of [[0, body], [1, strip]]) {
      if (part && !s.strip) continue;
      bind(g); gl.uniform1f(u.part, part); gl.uniform1f(u.fly, part ? s.fly : 0); gl.uniform1f(u.fade, s.fade);
      for (const side of [-1, 1]) { gl.uniform1f(u.side, side); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0); }
    }
    if (s.glowA > .01 && s.tear > .01) {
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(beam.p); u = beam.u; bind(quad);
      gl.uniform1f(u.asp, cw / ch); gl.uniform1f(u.view, view); gl.uniform3fv(u.pos, pos); gl.uniform3f(u.rot, 0, 0, rz); gl.uniform3fv(u.glow, s.glow); gl.uniform1f(u.glowA, s.glowA * s.fade); gl.uniform1f(u.tear, s.tear); gl.uniform1f(u.dir, s.dir); gl.uniform1f(u.t, t);
      gl.drawElements(gl.TRIANGLES, quad.n, gl.UNSIGNED_SHORT, 0);
    }
  }
  raf = requestAnimationFrame(frame);
  return { s, async wear(k) { const a = await packArt(k); if (!dead) { tex(a.colour, 0); tex(a.mask, 1); } }, stop() { dead = true; cancelAnimationFrame(raf); const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); } };
}

/* ---------- old film leader, for Mythic cards ---------- */
const nz = (a, k) => Math.sin(a * 3 + k) * .5 + Math.sin(a * 7 + k * 2.3) * .28 + Math.sin(a * 17 + k * 5.1) * .14 + Math.sin(a * 37 + k) * .08;
export function drawLeader(x, w, h, o) { // o: n, sweep 0..1, clue, burn 0..1, t
  const cx = w / 2, cy = h * .44, R = Math.min(w, h) * .33, f = 1 - Math.random() * .1;
  x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, w, h);
  const jx = (Math.random() - .5) * 3, jy = (Math.random() - .5) * 5; x.save(); x.translate(jx, jy);
  x.fillStyle = `rgb(${205 * f | 0},${193 * f | 0},${166 * f | 0})`; x.fillRect(-9, -9, w + 18, h + 18);
  x.fillStyle = "rgba(40,28,18,.34)"; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, w + h, -Math.PI / 2, -Math.PI / 2 + o.sweep * Math.PI * 2); x.closePath(); x.fill();
  x.strokeStyle = "rgba(28,18,12,.85)"; x.lineWidth = 2.5; x.beginPath(); x.moveTo(0, cy); x.lineTo(w, cy); x.moveTo(cx, 0); x.lineTo(cx, h); x.stroke();
  x.lineWidth = 6; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.stroke(); x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, R * .88, 0, 7); x.stroke();
  x.fillStyle = "#1c120c"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = `400 ${R * 1.35}px "Bebas Neue", Impact, sans-serif`; x.fillText(o.n, cx, cy + R * .09);
  if (o.clue) { let z = Math.min(64, w * .13); x.font = `400 ${z}px "Bebas Neue", Impact, sans-serif`; const m = x.measureText(o.clue).width; if (m > w * .88) { z *= w * .88 / m; x.font = `400 ${z}px "Bebas Neue", Impact, sans-serif`; } const ty = cy + R + z * 1.15; x.fillStyle = "#1c120c"; x.fillRect(cx - Math.min(m, w * .88) / 2 - 16, ty - z * .62, Math.min(m, w * .88) + 32, z * 1.14); x.fillStyle = "#e9dcbd"; x.fillText(o.clue, cx, ty + z * .04); }
  for (let i = 0; i < 26; i++) { x.fillStyle = Math.random() < .5 ? "rgba(20,12,8,.5)" : "rgba(255,248,226,.6)"; const r = Math.random() * 2.2; x.fillRect(Math.random() * w, Math.random() * h, r, r * (1 + Math.random() * 3)); }
  x.strokeStyle = "rgba(255,248,226,.4)"; x.lineWidth = 1; for (let i = 0; i < 3; i++) { const sx = Math.random() * w; x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + Math.random() * 6 - 3, h); x.stroke(); }
  x.restore();
  const v = x.createRadialGradient(cx, h / 2, Math.min(w, h) * .3, cx, h / 2, Math.hypot(w, h) * .55); v.addColorStop(0, "transparent"); v.addColorStop(1, "rgba(10,5,2,.75)"); x.fillStyle = v; x.fillRect(0, 0, w, h);
  if (o.burn > 0) {
    const holes = [[cx, cy, 1, 0], [w * .16, h * .74, .62, .22], [w * .86, h * .2, .6, .3], [w * .8, h * .86, .5, .42]], D = Math.hypot(w, h) * .82;
    const path = grow => { x.beginPath(); for (const [hx, hy, k, st] of holes) { const b = Math.max(0, (o.burn - st) / (1 - st)); if (!b) continue; const r = Math.pow(b, 1.7) * D * k + grow; for (let i = 0; i <= 120; i++) { const a = i / 120 * Math.PI * 2, q = r * (1 + .2 * nz(a, hx + o.t * .6)); x[i ? "lineTo" : "moveTo"](hx + Math.cos(a) * q, hy + Math.sin(a) * q); } x.closePath(); } };
    path(46); x.fillStyle = "rgba(60,26,6,.45)"; x.fill(); path(26); x.fillStyle = "rgba(24,8,2,.8)"; x.fill(); path(11); x.fillStyle = "#ff7a1c"; x.fill(); path(4); x.fillStyle = "#ffe7a2"; x.fill();
    x.globalCompositeOperation = "destination-out"; path(0); x.fillStyle = "#000"; x.fill(); x.globalCompositeOperation = "source-over";
  }
}

// The back of a card you own. Each rarity has its own colour and its own pattern, richer as the cards get rarer.
const BACK = {
  bronze: { in: "#7a4523", out: "#271207", line: "#e0a06a", light: "#ffdcb8", dark: "#8d5228", plate: "#1d0e06" },
  silver: { in: "#66707f", out: "#1d222b", line: "#dfe5ee", light: "#ffffff", dark: "#8a93a1", plate: "#12161c" },
  gold: { in: "#b27a14", out: "#3d2503", line: "#ffd978", light: "#fff4c8", dark: "#b9801c", plate: "#1e1203" },
  legend: { in: "#d2401c", out: "#3f0719", line: "#ffc27a", light: "#fff0cf", dark: "#d9772a", plate: "#22050d" },
  mythic: { in: "#7a3fc4", out: "#0f1140", line: "#efe2ff", light: "#ffffff", dark: "#a77fe0", plate: "#120a2c" },
};
const backs = {};
export async function rarityBack(tier) {
  if (backs[tier]) return backs[tier];
  try { await Promise.all([document.fonts.load('60px "Italiana"'), document.fonts.load('60px "Bebas Neue"')]); } catch (e) {}
  const B = BACK[tier] || BACK.bronze, w = 750, h = 1200, [c, x] = mk(w, h), cx = w / 2, cy = 432;
  const g = x.createRadialGradient(cx, cy, 30, cx, cy, 800); g.addColorStop(0, B.in); g.addColorStop(1, B.out); x.fillStyle = g; x.fillRect(0, 0, w, h);
  if (tier === "mythic") { const m = x.createLinearGradient(0, 0, w, h); ["#ff7ac8", "#8d5bff", "#35b6ff", "#4fe3b8", "#ffd36b", "#ff7ac8"].forEach((k, i) => m.addColorStop(i / 5, k)); x.globalAlpha = .5; x.fillStyle = m; x.fillRect(0, 0, w, h); x.globalAlpha = 1; }
  // the pattern, inside the frame
  x.save(); deco(x, 58, 58, w - 58, h - 58, 24); x.clip(); x.strokeStyle = x.fillStyle = B.line; x.lineWidth = 3;
  const rays = (n, a) => { x.globalAlpha = a; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, d = Math.PI / n / 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(t - d) * 1100, cy + Math.sin(t - d) * 1100); x.lineTo(cx + Math.cos(t + d) * 1100, cy + Math.sin(t + d) * 1100); x.closePath(); x.fill(); } };
  if (tier === "bronze") { x.globalAlpha = .38; for (let y = -60; y < h + 120; y += 44) { x.beginPath(); for (let i = 0; i <= 10; i++) x.lineTo(i * 75, y + (i % 2 ? 0 : 50)); x.stroke(); } }
  else if (tier === "silver") { x.globalAlpha = .34; for (let i = -20; i < 40; i++) { x.beginPath(); x.moveTo(cx + i * 75 - 600, 0); x.lineTo(cx + i * 75, 1200); x.moveTo(cx - i * 75 + 600, 0); x.lineTo(cx - i * 75, 1200); x.stroke(); } x.globalAlpha = .6; for (let r = 0; r <= 16; r++) for (let i = -6; i <= 6; i++) { const px = cx + i * 75 + (r % 2 ? 37.5 : 0), py = r * 75; x.beginPath(); x.moveTo(px, py - 9); x.lineTo(px + 6, py); x.lineTo(px, py + 9); x.lineTo(px - 6, py); x.fill(); } }
  else if (tier === "gold") { // fans, like the front of an old picture house
    for (let r = 0; r < 22; r++) for (let i = -1; i < 7; i++) { const px = i * 125 + (r % 2 ? 62.5 : 0), py = r * 62.5; x.globalAlpha = 1; x.beginPath(); x.arc(px, py, 62.5, 0, 7); x.fillStyle = r % 2 ? "#8a5a0c" : "#7a4e0a"; x.fill(); x.globalAlpha = .55; [60, 43, 26].forEach(q => { x.beginPath(); x.arc(px, py, q, 0, 7); x.stroke(); }); }
    const v = x.createRadialGradient(cx, cy, 200, cx, cy, 800); v.addColorStop(0, "rgba(255,200,80,.18)"); v.addColorStop(1, "rgba(40,20,0,.62)"); x.globalAlpha = 1; x.fillStyle = v; x.fillRect(0, 0, w, h); }
  else if (tier === "legend") { rays(30, .3); x.globalAlpha = .75; for (let i = 0; i < 30; i++) { const t = (i + .5) / 30 * Math.PI * 2; for (let q = 300; q < 900; q += 62) { x.beginPath(); x.arc(cx + Math.cos(t) * q, cy + Math.sin(t) * q, 3 + q / 220, 0, 7); x.fill(); } } }
  else { rays(24, .2); x.globalAlpha = .4; for (let q = 290; q < 1000; q += 58) { x.beginPath(); x.arc(cx, cy, q, 0, 7); x.stroke(); } x.globalAlpha = .95; for (let i = 0; i < 46; i++) { const t = i * 2.39996, q = 265 + i * 13.5; star(x, cx + Math.cos(t) * q, cy + Math.sin(t) * q, 9 + (i * 7 % 13), "#ffffff", "#e3ccff"); } }
  x.restore(); x.globalAlpha = 1;
  // frame, star and name plate
  x.strokeStyle = B.line; x.lineWidth = 10; deco(x, 34, 34, w - 34, h - 34, 24); x.stroke(); x.lineWidth = 3; deco(x, 56, 56, w - 56, h - 56, 24); x.stroke();
  x.beginPath(); x.arc(cx, cy, 226, 0, 7); x.fillStyle = B.plate; x.fill(); x.lineWidth = 9; x.stroke(); x.beginPath(); x.arc(cx, cy, 208, 0, 7); x.lineWidth = 2; x.stroke();
  x.fillStyle = B.line; for (let i = 0; i < 44; i++) { const t = i / 44 * Math.PI * 2; x.beginPath(); x.arc(cx + Math.cos(t) * 193, cy + Math.sin(t) * 193, 4, 0, 7); x.fill(); }
  star(x, cx, cy + 8, 168, B.light, B.dark);
  deco(x, 84, 690, w - 84, 852, 20); x.fillStyle = B.plate; x.fill(); x.lineWidth = 7; x.stroke(); deco(x, 98, 704, w - 98, 838, 16); x.lineWidth = 2; x.stroke();
  x.fillStyle = B.light; x.textBaseline = "middle"; x.font = "400 118px Italiana, Georgia, serif"; spaced(x, "FIDELIO", cx, 776, 14); // thickened a little, as the letters are very fine at card size
  x.strokeStyle = B.light; x.lineWidth = 2.5; { const w0 = [..."FIDELIO"].map(k => x.measureText(k).width); let q = cx - (w0.reduce((a, b) => a + b, 0) + 84) / 2; [..."FIDELIO"].forEach((k, i) => { x.strokeText(k, q, 776); q += w0[i] + 14; }); } x.strokeStyle = B.line;
  const t = tier.toUpperCase(); x.font = '400 54px "Bebas Neue", Impact, sans-serif'; const tw = x.measureText(t).width + t.length * 12 + 64; deco(x, cx - tw / 2, 880, cx + tw / 2, 954, 12); x.fillStyle = B.plate; x.fill(); x.lineWidth = 4; x.stroke(); x.fillStyle = B.line; spaced(x, t, cx, 920, 12);
  // a dark plate for the owner number, which goes on top as text
  deco(x, 100, 994, w - 100, 1112, 16); x.fillStyle = B.plate; x.fill(); x.lineWidth = 4; x.stroke();
  return backs[tier] = c.toDataURL("image/jpeg", .9);
}
