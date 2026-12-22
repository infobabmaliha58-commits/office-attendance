// QR + GPS attendance for 1 admin and 19 employees. Times are UAE (UTC+4).
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import QRCode from "qrcode";

export const config = { path: "/*", preferStatic: true };

const STEPS = ["in", "lunchOut", "lunchIn", "out"];
const LABEL = { in: "In Time", lunchOut: "Lunch Out", lunchIn: "Lunch In", out: "Final Out" };
const CODES = Array.from({ length: 19 }, (_, i) => "RKG" + String(i + 1).padStart(3, "0"));
const store = () => getStore({ name: "attendance", consistency: "strong" });
const get = (k) => store().get(k, { type: "json" });
const put = (k, v) => store().setJSON(k, v);
const uae = () => new Date(Date.now() + 4 * 3600e3).toISOString();
const today = () => uae().slice(0, 10);
const clock = () => uae().slice(11, 16);
const dmy = (d) => `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(2, 4)}`;
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let SECRET;
async function secret() {
  if (!SECRET) {
    await store().setJSON("secret", crypto.randomBytes(32).toString("hex"), { onlyIfNew: true });
    SECRET = await get("secret");
  }
  return SECRET;
}
const mac = (s) => crypto.createHmac("sha256", SECRET).update(s).digest("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const seal = (o) => { const p = Buffer.from(JSON.stringify(o)).toString("base64url"); return p + "." + mac(p); };
function unseal(v = "") {
  const [p, m] = v.split(".");
  if (!p || !m || !same(m, mac(p))) return null;
  const o = JSON.parse(Buffer.from(p, "base64url"));
  return o.exp > Date.now() ? o : null;
}
const qrToken = (code) => mac("emp:" + code).slice(0, 24);
const hashPw = (pw, salt = crypto.randomBytes(16).toString("hex")) =>
  salt + ":" + crypto.scryptSync(pw, salt, 32).toString("hex");
const checkPw = (pw, saved) => !!saved && same(hashPw(pw, saved.split(":")[0]), saved);

async function getUser(code) {
  if (code !== "ADMIN" && !CODES.includes(code)) return null;
  const saved = await get("user/" + code);
  const name = code === "ADMIN" ? "Admin" : "Employee " + Number(code.slice(3));
  return { code, name, active: true, ver: 0, fails: 0, lockedUntil: 0, ...saved };
}
const saveUser = (u) => put("user/" + u.code, u);
const allEmployees = () => Promise.all(CODES.map(getUser));

function distance(a, b, c, d) {
  const r = Math.PI / 180;
  const h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
function hours(r) {
  if (!(r.in && r.out) || !r.lunchOut !== !r.lunchIn)
    return ["", "", r.date === today() && !r.out ? "Jaari" : "Missing"];
  const lunch = r.lunchOut ? mins(r.lunchIn) - mins(r.lunchOut) : 0;
  const total = mins(r.out) - mins(r.in) - lunch;
  if (total < 0 || lunch < 0) return ["", "", "Galat time"];
  return [hm(total), hm(Math.max(0, total - 480)), "OK"];
}
function allowed(r) {
  if (!r?.in) return ["in"];
  if (r.out) return [];
  if (!r.lunchOut) return ["lunchOut", "out"];
  return r.lunchIn ? ["out"] : ["lunchIn"];
}

function page(user, body, msg = "", cookies = []) {
  const nav = !user ? "" : `<nav>${user.code === "ADMIN"
    ? '<a href="/report">Report</a><a href="/cards">QR Cards</a><a href="/employees">Employees</a><a href="/office">Office Location</a>'
    : `<a href="/">${esc(user.name)} (${user.code})</a>`}<form method="post" action="/logout"><button>Logout</button></form></nav>`;
  const h = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  cookies.forEach((c) => h.append("set-cookie", c));
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Office Attendance</title><style>
body{margin:0;font:16px system-ui,sans-serif;background:#f2f5f4;color:#17211f}
nav{background:#0f4c45;padding:12px 16px;display:flex;gap:16px;flex-wrap:wrap;align-items:center}nav a{color:#fff}nav form{margin-left:auto}
main{max-width:1000px;margin:auto;padding:16px}
input,select,button{font:inherit;padding:9px;border:1px solid #9bb0ac;border-radius:6px;max-width:100%;box-sizing:border-box}
button{background:#0f766e;color:#fff;border:0}button:disabled{opacity:.5}.wide{display:block;width:100%;margin:10px 0;padding:16px}
.msg{background:#fff3c4;padding:12px;border-radius:6px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;background:#fff}
td,th{border:1px solid #d5dfdd;padding:8px;text-align:left;white-space:nowrap}.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.cards{display:flex;flex-wrap:wrap;gap:12px}.qr{width:200px;background:#fff;padding:10px;text-align:center;break-inside:avoid}.qr svg{width:100%;height:auto}
@media print{nav,h2,main>p{display:none}}</style>${nav}<main>${msg ? `<p class="msg">${esc(msg)}</p>` : ""}${body}</main>`, { headers: h });
}
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
function go(to, msg, cookies = []) {
  const h = new Headers({ location: to });
  if (msg) cookies.push(cookie("msg", encodeURIComponent(msg), 30));
  cookies.forEach((c) => h.append("set-cookie", c));
  return new Response(null, { status: 303, headers: h });
}

const loginForm = (code) => `<h2>Office Attendance</h2><form method="post" action="/login">
<input class="wide" name="code" placeholder="Employee Code (RKG001) ya ADMIN" value="${esc(code)}" required>
<input class="wide" name="pw" type="password" placeholder="Password" required><button class="wide">Login</button></form>`;

export default async function handler(req) {
  await secret();
  const url = new URL(req.url), path = url.pathname, post = req.method === "POST";
  if (post && req.headers.get("origin") !== url.origin) return new Response("Forbidden", { status: 403 });
  const jar = Object.fromEntries((req.headers.get("cookie") || "").split("; ").filter(Boolean).map((c) => c.split(/=(.*)/s).slice(0, 2)));
  const msg = jar.msg ? decodeURIComponent(jar.msg) : "";
  const f = post ? new URLSearchParams(await req.text()) : url.searchParams;
  const sess = unseal(jar.s);
  let user = sess && (await getUser(sess.c));
  if (user && (!user.active || user.ver !== sess.v)) user = null;
  const show = (body) => page(user, body, msg, msg ? [cookie("msg", "", 0)] : []);
  const ticket = unseal(jar.t);

  const scan = path.match(/^\/e\/(RKG\d{3})\/([0-9a-f]{24})$/);
  if (scan) {
    const [, code, tok] = scan;
    if (!CODES.includes(code) || !same(tok, qrToken(code))) return new Response("Galat QR", { status: 404 });
    if (user && user.code !== code) return go("/", "Ye QR aapka nahi hai. Apna QR scan karein.");
    const c = [cookie("t", seal({ c: code, exp: Date.now() + 180e3 }), 180)];
    return go(user ? "/mark" : "/login?code=" + code, "", c);
  }

  if (path === "/login") {
    if (!post) return show(loginForm(url.searchParams.get("code") || ""));
    const code = (f.get("code") || "").trim().toUpperCase(), pw = f.get("pw") || "";
    const u = await getUser(code);
    if (u && u.lockedUntil > Date.now()) return go("/login", "Bahut zyada galat koshish. 10 minute baad try karein.");
    const env = process.env.ADMIN_PASSWORD || "";
    if (code === "ADMIN" && env.length < 8) return go("/login", "Netlify mein ADMIN_PASSWORD (8+ characters) set karke dobara deploy karein.");
    const ok = u && u.active && (code === "ADMIN" ? same(mac(pw), mac(env)) : checkPw(pw, u.pw));
    if (!ok) {
      if (u) { u.fails += 1; if (u.fails >= 5) { u.fails = 0; u.lockedUntil = Date.now() + 600e3; } await saveUser(u); }
      return go("/login?code=" + encodeURIComponent(code), "Code ya password galat hai.");
    }
    if (u.fails) { u.fails = 0; await saveUser(u); }
    const s = seal({ c: code, v: u.ver, exp: Date.now() + 90 * 86400e3 });
    return go(ticket?.c === code ? "/mark" : "/", "", [cookie("s", s, 90 * 86400)]);
  }
  if (path === "/logout" && post) return go("/login", "", [cookie("s", "", 0), cookie("t", "", 0)]);
  if (!user) return go("/login", msg);
  const admin = user.code === "ADMIN";

  if (!admin) {
    const day = today(), key = `att/${day}/${user.code}`;
    if (path === "/mark") {
      if (ticket?.c !== user.code) return go("/", "Attendance ke liye apna QR scan karein.");
      const cur = await store().getWithMetadata(key, { type: "json" });
      const row = cur?.data;
      if (!post) {
        const steps = allowed(row);
        return show(!steps.length ? "<h2>Aaj ki attendance poori ho chuki hai.</h2>" : `<h2>Attendance mark karein</h2>
<form method="post" id="f"><input type="hidden" name="lat"><input type="hidden" name="lng"><input type="hidden" name="acc"><input type="hidden" name="step">
${steps.map((s) => `<button type="button" class="wide" data-step="${s}">${LABEL[s]}</button>`).join("")}</form>
<p id="st">Button dabayein aur location ki permission dein.</p><script>
const f=document.getElementById('f'),st=document.getElementById('st'),bs=[...f.querySelectorAll('button')];
bs.forEach(b=>b.onclick=()=>{bs.forEach(x=>x.disabled=true);st.textContent='Location check ho rahi hai...';
const fail=()=>{st.textContent='Location nahi mili. Location on karke permission dein.';bs.forEach(x=>x.disabled=false)};
if(!navigator.geolocation)return fail();
navigator.geolocation.getCurrentPosition(p=>{f.lat.value=p.coords.latitude;f.lng.value=p.coords.longitude;f.acc.value=p.coords.accuracy;f.step.value=b.dataset.step;f.submit()},fail,{enableHighAccuracy:true,timeout:20000,maximumAge:0})});
</script>`);
      }
      const office = await get("office");
      if (!office) return go("/mark", "Admin ne abhi office location set nahi ki.");
      const [lat, lng, acc] = ["lat", "lng", "acc"].map((k) => parseFloat(f.get(k)));
      if (![lat, lng, acc].every(Number.isFinite)) return go("/mark", "Location nahi mili.");
      if (acc > 100) return go("/mark", `GPS saaf nahi hai (±${Math.round(acc)} m). Khidki ke paas dobara try karein.`);
      const d = distance(office.lat, office.lng, lat, lng);
      if (d > office.radius) return go("/mark", `Aap office se bahar hain (${Math.round(d)} m door, limit ${office.radius} m).`);
      const step = f.get("step");
      if (row && Date.now() - row.last < 120e3) return go("/mark", "Abhi scan hua tha. 2 minute baad try karein.");
      if (!allowed(row).includes(step)) return go("/mark", "Ye entry abhi nahi ho sakti.");
      const time = clock();
      const res = await store().setJSON(key, { ...row, date: day, [step]: time, last: Date.now() },
        cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
      if (!res.modified) return go("/mark", "Dobara try karein.");
      return go("/", `${LABEL[step]} save ho gaya: ${time}`, [cookie("t", "", 0)]);
    }
    const row = await get(key);
    return show(`<h2>Aaj ki attendance</h2><table>${STEPS.map((s) => `<tr><th>${LABEL[s]}</th><td>${row?.[s] || "-"}</td></tr>`).join("")}</table>
<p>Entry ke liye apna QR card phone camera se scan karein.</p>`);
  }

  const emps = await allEmployees();
  const options = (sel) => emps.map((e) => `<option value="${e.code}"${e.code === sel ? " selected" : ""}>${e.code} - ${esc(e.name)}</option>`).join("");

  if (path === "/cards") {
    const cards = await Promise.all(emps.filter((e) => e.active).map(async (e) =>
      `<div class="qr">${await QRCode.toString(`${url.origin}/e/${e.code}/${qrToken(e.code)}`, { type: "svg" })}<b>${esc(e.name)}</b><br>${e.code}</div>`));
    return show(`<h2>Employee QR Cards</h2><p>Ctrl+P se print karein. Har employee ko sirf uska card dein.</p><div class="cards">${cards.join("")}</div>`);
  }

  if (path === "/employees") {
    if (post) {
      const u = await getUser(f.get("code"));
      const name = (f.get("name") || "").trim().slice(0, 60), pw = f.get("pw") || "";
      if (!u || u.code === "ADMIN" || !name) return go("/employees", "Naam zaroori hai.");
      if (pw && pw.length < 6) return go("/employees", "Password kam se kam 6 characters ka ho.");
      u.name = name; u.active = f.has("active");
      if (pw) { u.pw = hashPw(pw); u.ver += 1; u.fails = 0; u.lockedUntil = 0; }
      await saveUser(u);
      return go("/employees", u.code + " save ho gaya.");
    }
    return show(`<h2>Employees</h2><p>Naam aur password (6+ characters) dein. Khali chhodne se purana password rahega.</p>${emps.map((e) =>
      `<form method="post" class="row"><input type="hidden" name="code" value="${e.code}"><b>${e.code}</b><input name="name" value="${esc(e.name)}" required>
<input name="pw" placeholder="${e.pw ? "Naya password" : "Password set karein"}" autocomplete="off"><label><input type="checkbox" name="active"${e.active ? " checked" : ""}> Active</label><button>Save</button></form>`).join("")}`);
  }

  if (path === "/office") {
    if (post) {
      const [lat, lng, radius] = ["lat", "lng", "radius"].map((k) => parseFloat(f.get(k)));
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && radius >= 10 && radius <= 1000))
        return go("/office", "Latitude, longitude ya radius sahi nahi hai.");
      await put("office", { lat, lng, radius });
      return go("/office", "Office location save ho gayi.");
    }
    const o = await get("office");
    return show(`<h2>Office Location</h2><form method="post"><p>Latitude <input name="lat" id="lat" value="${o?.lat ?? ""}" required></p>
<p>Longitude <input name="lng" id="lng" value="${o?.lng ?? ""}" required></p>
<p>Radius (metre) <input name="radius" type="number" min="10" max="1000" step="any" value="${o?.radius ?? 50}" required></p>
<button type="button" onclick="here()">Meri current location lein</button> <button>Save</button></form><p id="st">Office ke andar se location lein.</p><script>
function here(){const st=document.getElementById('st');st.textContent='Location li ja rahi hai...';
navigator.geolocation.getCurrentPosition(p=>{document.getElementById('lat').value=p.coords.latitude;document.getElementById('lng').value=p.coords.longitude;
st.textContent='Accuracy: ±'+Math.round(p.coords.accuracy)+' m. Ab Save dabayein.'},()=>st.textContent='Location nahi mili.',{enableHighAccuracy:true,timeout:20000,maximumAge:0})}</script>`);
  }

  if (path === "/edit") {
    const e = emps.find((x) => x.code === f.get("emp")), day = f.get("date") || "";
    if (!e || !isDay(day)) return go("/report", "Employee ya date galat hai.");
    const key = `att/${day}/${e.code}`, row = await get(key);
    if (post) {
      const note = (f.get("note") || "").trim().slice(0, 200);
      const vals = Object.fromEntries(STEPS.map((s) => [s, f.get(s) || undefined]));
      if (!note || Object.values(vals).some((v) => v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))
        return go(`/edit?emp=${e.code}&date=${day}`, "Sahi time aur change ki wajah likhein.");
      await put(key, { date: day, ...vals, last: 0, note: `${dmy(today())} ${clock()} admin: ${note}` });
      return go(`/report?from=${day}&to=${day}`, "Save ho gaya.");
    }
    return show(`<h2>${e.code} - ${esc(e.name)} (${dmy(day)})</h2><form method="post"><input type="hidden" name="emp" value="${e.code}"><input type="hidden" name="date" value="${day}">
${STEPS.map((s) => `<p>${LABEL[s]} <input type="time" name="${s}" value="${row?.[s] || ""}"></p>`).join("")}
<input class="wide" name="note" placeholder="Change ki wajah" required><button class="wide">Save</button></form>`);
  }

  if (path === "/report" || path === "/report.csv") {
    const from = isDay(f.get("from") || "") ? f.get("from") : today();
    const to = isDay(f.get("to") || "") ? f.get("to") : today();
    const pick = f.get("emp") || "";
    const days = [];
    // At most 62 days per report, newest first.
    for (let t = Date.parse(to); t >= Date.parse(from) && days.length < 62; t -= 86400e3) days.push(new Date(t).toISOString().slice(0, 10));
    const keys = (await Promise.all(days.map((d) => store().list({ prefix: `att/${d}/` })))).flatMap((l) => l.blobs.map((b) => b.key).sort());
    const rows = await Promise.all(keys.filter((k) => !pick || k.endsWith("/" + pick)).map(async (k) => {
      const r = await get(k), code = k.split("/")[2];
      return { ...r, code, name: emps.find((e) => e.code === code)?.name, h: hours(r) };
    }));
    if (path === "/report.csv") {
      const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
      const lines = [["Date", "Employee Code", "Name", ...STEPS.map((s) => LABEL[s]), "Working Hours", "Overtime", "Status", "Note"],
        ...rows.map((r) => [dmy(r.date), r.code, r.name, ...STEPS.map((s) => r[s]), ...r.h, r.note])];
      return new Response("\ufeff" + lines.map((l) => l.map(cell).join(",")).join("\r\n"),
        { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=attendance.csv" } });
    }
    return show(`<h2>Attendance Report</h2><form class="row">From <input type="date" name="from" value="${from}"> To <input type="date" name="to" value="${to}">
<select name="emp"><option value="">Sab employees</option>${options(pick)}</select><button>Dikhayein</button>
<a href="/report.csv?from=${from}&to=${to}&emp=${encodeURIComponent(pick)}">Excel (CSV) download</a></form>
<div class="scroll"><table><tr><th>Date</th><th>Code</th><th>Name</th>${STEPS.map((s) => `<th>${LABEL[s]}</th>`).join("")}<th>Hours</th><th>Overtime</th><th>Status</th><th></th></tr>
${rows.map((r) => `<tr><td>${dmy(r.date)}</td><td>${r.code}</td><td>${esc(r.name)}</td>${STEPS.map((s) => `<td>${r[s] || "-"}</td>`).join("")}<td>${r.h[0]}</td><td>${r.h[1]}</td>
<td title="${esc(r.note)}">${r.h[2]}${r.note ? " *" : ""}</td><td><a href="/edit?emp=${r.code}&date=${r.date}">Edit</a></td></tr>`).join("") || '<tr><td colspan="11">Koi entry nahi.</td></tr>'}</table></div>
<h3>Manual entry</h3><form class="row" action="/edit"><select name="emp">${options("")}</select><input type="date" name="date" value="${to}" required><button>Kholein</button></form>`);
  }
  return go("/report", msg);
}
