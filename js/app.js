const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const app = document.getElementById("app");
const nav = document.getElementById("nav");
const CATS = ["Phone","Laptop","Bag","Wallet","ID / Documents","Keys","Clothing","Jewellery","Other"];
let user = null, profile = null;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => new Date().toLocaleDateString("en-CA");
const options = (list, sel) => list.map(x => `<option ${x === sel ? "selected" : ""}>${x}</option>`).join("");
const list = (rows, fn, empty) => rows.length ? rows.map(fn).join("") : `<p>${empty}</p>`;
function say(text) {
  const m = document.getElementById("msg");
  m.textContent = text;
  setTimeout(() => m.textContent = "", 5000);
}
async function run(query) {
  const { data, error } = await query;
  if (error) { say(error.message); throw error; }
  return data;
}
const card = (r, extra = "") => `<div class="card">
  ${r.photo_url ? `<img src="${esc(r.photo_url)}" alt="${esc(r.item_name)}">` : ""}
  <h3>${esc(r.item_name)}</h3><span class="tag">${esc(r.type)} · ${esc(r.status)}</span>
  <p>${esc(r.category)} · ${esc(r.colour)} · ${esc(r.brand)}</p>
  <p>📍 ${esc(r.location)}<br>📅 ${esc(r.event_date)}</p>
  <p>${esc(r.description)}</p>${extra}</div>`;
const claimButton = r => r.status === "open" && r.user_id !== user?.id
  ? `<a class="btn" href="#claim/${r.id}">Claim this item</a>` : "";

const found = () => db.from("reports").select("*").eq("type", "found").neq("status", "rejected")
  .order("created_at", { ascending: false });

const views = {
  async home() {
    const rows = await run(found().limit(6));
    app.innerHTML = `<section class="hero"><h1>Lost something? Let's help you find it.</h1>
      <p>Report, match and recover items across your campus and community.</p>
      <a class="btn" href="#report/lost">Report Lost Item</a>
      <a class="btn" href="#report/found">Report Found Item</a>
      <a class="btn" href="#browse">Browse Found Items</a></section>
      <h2>Recent found items</h2><div class="grid">${list(rows, r => card(r, claimButton(r)), "No items yet.")}</div>`;
  },

  async browse() {
    app.innerHTML = `<h2>Found items</h2><form id="search" class="card">
      <input name="item_name" placeholder="Item name">
      <select name="category"><option value="">All categories</option>${options(CATS)}</select>
      <input name="colour" placeholder="Colour"><input name="location" placeholder="Location">
      <label>Date found<input type="date" name="event_date"></label>
      <button>🔍 Search</button></form><div id="results" class="grid"></div>`;
    const form = document.getElementById("search");
    const search = async e => {
      e?.preventDefault();
      let q = found();
      for (const [key, value] of new FormData(form)) {
        if (!value) continue;
        q = ["category", "event_date"].includes(key) ? q.eq(key, value) : q.ilike(key, `%${value}%`);
      }
      const rows = await run(q);
      document.getElementById("results").innerHTML = list(rows, r => card(r, claimButton(r)), "No matching items.");
    };
    form.onsubmit = search;
    await search();
  },

  async auth() {
    app.innerHTML = `<form id="f" class="card"><h2>Login or Register</h2>
      <input name="full_name" placeholder="Full name (register only)">
      <input name="phone" placeholder="Phone (register only)">
      <input name="email" type="email" placeholder="Email" required>
      <input name="password" type="password" placeholder="Password (min 6)" minlength="6" required>
      <button value="login">Login</button><button value="register">Register</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      const { email, password, full_name, phone } = Object.fromEntries(new FormData(e.target));
      const { data, error } = e.submitter.value === "login"
        ? await db.auth.signInWithPassword({ email, password })
        : await db.auth.signUp({ email, password, options: { data: { full_name, phone } } });
      if (error) return say(error.message);
      if (!data.session) return say("Check your email to confirm your account.");
      await loadUser();
      location.hash = "dashboard";
    };
  },

  async report(type) {
    const lost = type === "lost";
    app.innerHTML = `<form id="f" class="card"><h2>Report ${lost ? "Lost" : "Found"} Item</h2>
      <input name="item_name" placeholder="Item name" required>
      <select name="category" required>${options(CATS)}</select>
      <input name="colour" placeholder="Colour" required><input name="brand" placeholder="Brand">
      <textarea name="description" placeholder="Description" required></textarea>
      <input name="location" placeholder="Location ${lost ? "lost" : "found"}" required>
      <label>Date ${lost ? "lost" : "found"}<input type="date" name="event_date" max="${today()}" required></label>
      <label>Photograph (max 5 MB)<input type="file" name="photo" accept="image/*"></label>
      ${lost ? `<textarea name="details" placeholder="Private identifying details (marks, contents)"></textarea>`
             : "<p>Do not reveal hidden marks here. The true owner should prove them.</p>"}
      <button>Submit report</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      const button = e.submitter;
      const row = Object.fromEntries(new FormData(e.target));
      const file = row.photo;
      delete row.photo;
      if (file.size > 5e6) return say("Photo is larger than 5 MB.");
      button.disabled = true; button.textContent = "Uploading…";
      try {
        if (file.size) {
          const path = `${user.id}/${Date.now()}.${file.name.split(".").pop()}`;
          await run(db.storage.from("item-photos").upload(path, file));
          row.photo_url = db.storage.from("item-photos").getPublicUrl(path).data.publicUrl;
        }
        await run(db.from("reports").insert({ ...row, type, user_id: user.id }));
        location.hash = "dashboard";
        say("Report saved. Matches will appear on your dashboard.");
      } finally { button.disabled = false; button.textContent = "Submit report"; }
    };
  },

  async claim(id) {
    const r = await run(db.from("reports").select("*").eq("id", id).single());
    app.innerHTML = `${card(r)}<form id="f" class="card"><h2>Prove ownership</h2>
      <textarea name="evidence" minlength="20" required placeholder="Unique marks, contents, serial number, receipt details…"></textarea>
      <button>Submit claim</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      await run(db.from("claims").insert({ report_id: r.id, user_id: user.id, evidence: e.target.evidence.value }));
      location.hash = "dashboard";
      say("Claim sent for review.");
    };
  },

  async dashboard() {
    const [notes, reports, claims] = await Promise.all([
      run(db.from("notifications").select("*, item:reports!found_report_id(*)").eq("user_id", user.id).order("created_at", { ascending: false })),
      run(db.from("reports").select("*").eq("user_id", user.id)),
      run(db.from("claims").select("*, report:reports(item_name)").eq("user_id", user.id))
    ]);
        app.innerHTML = `<h2>Welcome, ${esc(profile.full_name)}</h2>
      <button onclick="enablePush()">🔔 Enable phone alerts</button>
      <h3>🔔 Possible matches (${notes.filter(n => !n.is_read).length} unread)</h3>
      <div class="grid">${list(notes, n => card(n.item, `<p><b>${n.score}% match</b> ${n.is_read ? "(read)" : "🆕"}</p>
        ${claimButton(n.item)}${n.is_read ? "" : `<button onclick="markRead(${n.id})">Mark as read</button>`}`), "No matches yet.")}</div>
            <h3>📋 My claims</h3>${list(claims, c => `<div class="card">${esc(c.report?.item_name)} <span class="tag">${c.status}</span>
        ${c.status === "approved" ? "<p>✅ Approved. Collect it at the designated office with your ID.</p>" : ""}
        ${c.status === "rejected" ? "<p>❌ Your claim was not approved.</p>" : ""}
        ${c.status !== "pending" && !c.seen ? `<button onclick="markSeen(${c.id})">Mark as read</button>` : ""}</div>`, "No claims yet.")}
      <h3>📦 My reports</h3><div class="grid">${list(reports, r => card(r), "No reports yet.")}</div>`;
  },

  async admin() {
    if (profile.role !== "admin") return location.hash = "home";
    const [reports, claims, matches, history] = await Promise.all([
      run(db.from("reports").select("*").order("created_at", { ascending: false })),
      run(db.from("claims").select("*, report:reports(item_name,description), claimant:profiles(full_name,phone)")),
      run(db.from("notifications").select("score, lost:reports!lost_report_id(item_name), found:reports!found_report_id(item_name)")),
      run(db.from("status_history").select("*, report:reports(item_name)").order("changed_at", { ascending: false }).limit(10))
    ]);
    const stats = {
      "Lost reports": reports.filter(r => r.type === "lost").length,
      "Found reports": reports.filter(r => r.type === "found").length,
      "Pending claims": claims.filter(c => c.status === "pending").length,
      "Returned items": reports.filter(r => r.type === "found" && r.status === "returned").length,
      "Possible matches": matches.length
    };
    app.innerHTML = `<h2>Administrator</h2>
      <div class="grid">${Object.entries(stats).map(([k, v]) => `<div class="card"><h2>${v}</h2>${k}</div>`).join("")}</div>
      <h3>Claims</h3>${list(claims, c => `<div class="card"><b>${esc(c.report.item_name)}</b> by ${esc(c.claimant.full_name)} (${esc(c.claimant.phone)})
        <p>Item: ${esc(c.report.description)}</p><p>Evidence: ${esc(c.evidence)}</p><span class="tag">${c.status}</span>
        ${c.status === "pending" ? `<button onclick="review(${c.id},'approved')">Approve</button><button onclick="review(${c.id},'rejected')">Reject</button>` : ""}</div>`, "No claims.")}
      <h3>Possible matches</h3>${list(matches, m => `<div class="card">${esc(m.lost.item_name)} ↔ ${esc(m.found.item_name)}: ${m.score}%</div>`, "None.")}
      <h3>All lost and found reports</h3><div class="grid">${list(reports, r => card(r, `<p>${esc(r.details)}</p>
        <label>Status<select onchange="setStatus(${r.id},this.value)">${options(["open","claimed","returned","rejected"], r.status)}</select></label>`), "None.")}</div>
      <h3>Recent status changes</h3>${list(history, h => `<div class="card">${esc(h.report.item_name)}: ${h.old_status} → ${h.new_status}</div>`, "None.")}`;
  }
};

async function change(table, values, id) {
  await run(db.from(table).update(values).eq("id", id));
  render();
}
const markRead = id => change("notifications", { is_read: true }, id);
const review = (id, status) => change("claims", { status }, id);
const setStatus = (id, status) => change("reports", { status }, id);

async function loadUser() {
  user = (await db.auth.getSession()).data.session?.user || null;
  profile = user ? await run(db.from("profiles").select("*").eq("id", user.id).single()) : null;
}
  refreshAlerts();   // new line
  app.innerHTML = `<div class="loader"></div>`;

async function render() {
  let [page, arg] = (location.hash.slice(1) || "home").split("/");
  if (!views[page]) page = "home";
  if (!user && ["report", "claim", "dashboard", "admin"].includes(page)) page = "auth";
  nav.classList.remove("open");
  nav.innerHTML = `<a href="#home">Home</a><a href="#browse">Browse</a>` + (user
    ? `<a href="#dashboard">Dashboard</a>${profile.role === "admin" ? '<a href="#admin">Admin</a>' : ""}<a href="#" id="out">Logout</a>`
    : `<a href="#auth">Login</a>`);
  if (user) document.getElementById("out").onclick = async e => {
    e.preventDefault();
        const worker = await navigator.serviceWorker?.getRegistration();
    await (await worker?.pushManager?.getSubscription())?.unsubscribe();
    await db.auth.signOut();
    await loadUser();
    location.hash = "home";
    render();
  };
  app.innerHTML = `<div class="loader"></div>`;
  try { await views[page](arg); }
  catch (err) { console.error(err); app.innerHTML = "<p>Could not load this page. Check your connection and setup.</p>"; }
}

document.getElementById("menu").onclick = () => nav.classList.toggle("open");
window.addEventListener("hashchange", render);
loadUser().finally(render);

let lastCount = 0;

async function refreshAlerts() {
  if (!user) { lastCount = 0; return; }
  const count = async query => (await query).count || 0;
  const head = { count: "exact", head: true };
  const total =
    await count(db.from("notifications").select("*", head).eq("user_id", user.id).eq("is_read", false)) +
    await count(db.from("claims").select("*", head).eq("user_id", user.id).eq("seen", false).neq("status", "pending"));
  const link = nav.querySelector('a[href="#dashboard"]');
  if (link) link.textContent = total ? `Dashboard 🔔${total}` : "Dashboard";
  if (total > lastCount) say(`🔔 You have ${total} new alert(s). Open your Dashboard.`);
  lastCount = total;
}

async function markSeen(id) {
  await run(db.rpc("mark_claim_seen", { cid: id }));
  render();
}

setInterval(refreshAlerts, 30000);

async function enablePush() {
  if (!("PushManager" in window)) return say("Not supported here. On iPhone, add the site to your Home Screen first.");
  if (await Notification.requestPermission() !== "granted") return say("Notifications were not allowed.");
  await navigator.serviceWorker.register("sw.js");
  const worker = await navigator.serviceWorker.ready;
  const sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
  await run(db.rpc("save_push", { sub: sub.toJSON() }));
  say("Phone alerts enabled.");
}