const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const app = document.getElementById("app");
const nav = document.getElementById("nav");
let user = null, profile = null, lastCount = 0, justRegistered = false;
let lang = localStorage.getItem("lang") || "en";
let theme = localStorage.getItem("theme") || "default";

const t = (en, fr) => lang === "fr" ? fr : en;
const CATS = { "Phone":"Téléphone", "Laptop":"Ordinateur portable", "Bag":"Sac", "Wallet":"Portefeuille", "ID / Documents":"Pièces / Documents", "Keys":"Clés", "Clothing":"Vêtement", "Jewellery":"Bijou", "Other":"Autre" };
const WORDS = { lost:"perdu", found:"trouvé", open:"ouvert", claimed:"réclamé", returned:"restitué", rejected:"rejeté", pending:"en attente", approved:"approuvé" };
const word = w => t(w, WORDS[w]);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const catOptions = () => Object.entries(CATS).map(([en, fr]) => `<option value="${en}">${t(en, fr)}</option>`).join("");
const list = (rows, fn, empty) => rows.length ? rows.map(fn).join("") : `<div class="card">${empty}</div>`;
const stats = items => `<div class="stats">${items.map(([n, label]) => `<div class="card"><b>${n}</b>${label}</div>`).join("")}</div>`;
const field = (name, label, extra = "") => `<input name="${name}" placeholder="${label}" ${extra}>`;

function say(text) {
  const box = document.getElementById("msg");
  box.textContent = text;
  setTimeout(() => box.textContent = "", 5000);
}
async function run(query) {
  const { data, error } = await query;
  if (error) { say(error.message); throw error; }
  return data;
}
const card = (r, extra = "") => `<div class="card">
  ${r.photo_url ? `<img class="photo" src="${esc(r.photo_url)}" alt="">` : `<div class="photo">📦</div>`}
  <h3>${esc(r.item_name)}</h3><span class="tag">${word(r.type)} · ${word(r.status)}</span>
  <p>${esc(t(r.category, CATS[r.category]))} · ${esc(r.colour)} ${esc(r.brand)}<br>📍 ${esc(r.location)}<br>📅 ${esc(r.event_date)}</p>
  <p>${esc(r.description)}</p>${extra}</div>`;
const claimButton = r => r.status === "open" && r.user_id !== user?.id
  ? `<a class="btn" href="#claim/${r.id}">${t("Claim this item", "Réclamer cet objet")}</a>` : "";
const found = () => db.from("reports").select("*").eq("type", "found").neq("status", "rejected").order("created_at", { ascending: false });
const actions = () => `<a class="btn" href="#report/lost">${t("Report Lost Item", "Signaler une perte")}</a>
  <a class="btn" href="#report/found">${t("Report Found Item", "Signaler un objet trouvé")}</a>
  <a class="btn" href="#browse">${t("Browse Found Items", "Voir les objets trouvés")}</a>`;

async function subscription() {
  if (!("PushManager" in window) || Notification.permission !== "granted") return null;
  const worker = await navigator.serviceWorker.getRegistration();
  return worker ? worker.pushManager.getSubscription() : null;
}

const views = {
  async home() {
    const rows = await run(found().limit(6));
    app.innerHTML = `<section class="hero"><h1>${t("Lost something? Let's find it.", "Objet perdu ? Retrouvons-le.")}</h1>
      <p>${t("Report, match and recover items in your community.", "Signalez, comparez et récupérez vos objets.")}</p>${actions()}</section>
      <h2>${t("Recently found", "Trouvés récemment")}</h2><div class="grid">${list(rows, r => card(r, claimButton(r)), t("No items yet.", "Aucun objet pour le moment."))}</div>`;
  },

  async browse() {
    app.innerHTML = `<h2>${t("Found items", "Objets trouvés")}</h2><form id="f" class="card">
      ${field("item_name", t("Item name", "Nom de l'objet"))}
      <select name="category"><option value="">${t("All categories", "Toutes les catégories")}</option>${catOptions()}</select>
      ${field("colour", t("Colour", "Couleur"))}${field("location", t("Location", "Lieu"))}
      <label>${t("Date found", "Date de découverte")}<input type="date" name="event_date"></label>
      <button>🔍 ${t("Search", "Rechercher")}</button></form><div id="results" class="grid"></div>`;
    const form = document.getElementById("f");
    form.onsubmit = async e => {
      e?.preventDefault();
      let q = found();
      for (const [key, value] of new FormData(form))
        if (value) q = ["category", "event_date"].includes(key) ? q.eq(key, value) : q.ilike(key, `%${value}%`);
      const rows = await run(q);
      document.getElementById("results").innerHTML = list(rows, r => card(r, claimButton(r)), t("No matching items.", "Aucun résultat."));
    };
    await form.onsubmit();
  },

  async auth() {
    app.innerHTML = `<form id="f" class="card"><h2>${t("Login or Register", "Connexion ou inscription")}</h2>
      ${field("full_name", t("Full name (register only)", "Nom complet (inscription)"))}
      ${field("phone", t("Phone (register only)", "Téléphone (inscription)"))}
      ${field("email", "Email", 'type="email" required')}
      ${field("password", t("Password (min 6)", "Mot de passe (6 min.)"), 'type="password" minlength="6" required')}
      <button value="login">${t("Login", "Se connecter")}</button><button value="register">${t("Register", "S'inscrire")}</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      const { email, password, full_name, phone } = Object.fromEntries(new FormData(e.target));
      const register = e.submitter.value === "register";
      if (register && !full_name.trim()) return say(t("Enter your full name.", "Entrez votre nom complet."));
      const { data, error } = register
        ? await db.auth.signUp({ email, password, options: { data: { full_name, phone } } })
        : await db.auth.signInWithPassword({ email, password });
      if (error) return say(error.message);
      if (!data.session) return say(t("Check your email to confirm.", "Confirmez par e-mail."));
      justRegistered = register;
      await loadUser();
      location.hash = "dashboard";
    };
  },

  async report(type) {
    const lost = type === "lost";
    app.innerHTML = `<form id="f" class="card"><h2>${lost ? t("Report a lost item", "Signaler un objet perdu") : t("Report a found item", "Signaler un objet trouvé")}</h2>
      ${field("item_name", t("Item name", "Nom de l'objet"), "required")}
      <select name="category">${catOptions()}</select>
      ${field("colour", t("Colour", "Couleur"), "required")}${field("brand", t("Brand", "Marque"))}
      <textarea name="description" placeholder="Description" required></textarea>
      ${field("location", t("Location", "Lieu"), "required")}
      <label>Date<input type="date" name="event_date" max="${new Date().toLocaleDateString("en-CA")}" required></label>
      <label>${t("Photo (max 5 MB)", "Photo (5 Mo max)")}<input type="file" name="photo" accept="image/*"></label>
      ${lost ? `<textarea name="details" placeholder="${t("Private identifying details", "Signes distinctifs (privés)")}"></textarea>` : ""}
      <button>${t("Submit report", "Envoyer")}</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      const button = e.submitter;
      const row = Object.fromEntries(new FormData(e.target));
      const file = row.photo;
      delete row.photo;
      if (file.size > 5e6) return say(t("Photo is too large.", "Photo trop volumineuse."));
      button.disabled = true;
      try {
        if (file.size) {
          const path = `${user.id}/${Date.now()}.${file.name.split(".").pop()}`;
          await run(db.storage.from("item-photos").upload(path, file));
          row.photo_url = db.storage.from("item-photos").getPublicUrl(path).data.publicUrl;
        }
        await run(db.from("reports").insert({ ...row, type, user_id: user.id }));
        location.hash = "dashboard";
        say(t("Report saved.", "Signalement enregistré."));
      } finally { button.disabled = false; }
    };
  },

  async claim(id) {
    const r = await run(db.from("reports").select("*").eq("id", id).single());
    app.innerHTML = `<form id="f" class="card">${card(r)}<h2>${t("Prove ownership", "Prouvez que c'est à vous")}</h2>
      <textarea name="evidence" minlength="20" required placeholder="${t("Unique marks, contents, serial number…", "Marques, contenu, numéro de série…")}"></textarea>
      <button>${t("Submit claim", "Envoyer la demande")}</button></form>`;
    document.getElementById("f").onsubmit = async e => {
      e.preventDefault();
      await run(db.from("claims").insert({ report_id: r.id, user_id: user.id, evidence: e.target.evidence.value }));
      location.hash = "dashboard";
      say(t("Claim sent.", "Demande envoyée."));
    };
  },

  async dashboard() {
    const [notes, reports, claims, sub] = await Promise.all([
      run(db.from("notifications").select("*, item:reports!found_report_id(*)").eq("user_id", user.id).order("created_at", { ascending: false })),
      run(db.from("reports").select("*").eq("user_id", user.id).order("created_at", { ascending: false })),
      run(db.from("claims").select("*, report:reports(item_name)").eq("user_id", user.id)),
      subscription()
    ]);
    if (sub) await db.rpc("save_push", { sub: sub.toJSON() });
    const name = esc(profile.full_name);
    app.innerHTML = `<section class="hero"><div class="row"><div class="avatar">${esc(profile.full_name?.[0]?.toUpperCase())}</div>
        <div><h1>${justRegistered ? t("Welcome", "Bienvenue") : t("Welcome back", "Bon retour")}, ${name}! 👋</h1>
        <p>${justRegistered ? t("Your account is ready.", "Votre compte est prêt.") : t("Here is your activity.", "Voici votre activité.")}</p></div></div>
        ${actions()}${sub ? "" : `<button onclick="enablePush()">🔔 ${t("Enable phone alerts", "Activer les alertes")}</button>`}</section>
      ${stats([[notes.filter(n => !n.is_read).length, t("New matches", "Nouvelles correspondances")], [claims.length, t("My claims", "Mes demandes")], [reports.length, t("My reports", "Mes signalements")]])}
      <h2>🔔 ${t("Possible matches", "Correspondances possibles")}</h2>
      <div class="grid">${list(notes, n => card(n.item, `<p><span class="tag">${n.score}% match</span></p>${claimButton(n.item)}
        ${n.is_read ? "" : `<button onclick="markRead(${n.id})">${t("Mark as read", "Marquer comme lu")}</button>`}`), t("No matches yet.", "Aucune correspondance."))}</div>
      <h2>📋 ${t("My claims", "Mes demandes")}</h2>${list(claims, c => `<div class="card"><b>${esc(c.report?.item_name)}</b> <span class="tag">${word(c.status)}</span>
        ${c.status === "approved" ? `<p>✅ ${t("Collect it at the designated office with your ID.", "Retirez-le au bureau désigné avec votre pièce d'identité.")}</p>` : ""}
        ${c.status !== "pending" && !c.seen ? `<br><button onclick="markSeen(${c.id})">${t("Mark as read", "Marquer comme lu")}</button>` : ""}</div>`, t("No claims yet.", "Aucune demande."))}
      <h2>📦 ${t("My reports", "Mes signalements")}</h2><div class="grid">${list(reports, r => card(r), t("No reports yet.", "Aucun signalement."))}</div>`;
    justRegistered = false;
  },

  async admin() {
    if (profile.role !== "admin") return location.hash = "home";
    const [reports, claims, matches, history] = await Promise.all([
      run(db.from("reports").select("*").order("created_at", { ascending: false })),
      run(db.from("claims").select("*, report:reports(item_name,description), claimant:profiles(full_name,phone)")),
      run(db.from("notifications").select("score, lost:reports!lost_report_id(item_name), found:reports!found_report_id(item_name)")),
      run(db.from("status_history").select("*, report:reports(item_name)").order("changed_at", { ascending: false }).limit(10))
    ]);
    app.innerHTML = `<section class="hero"><h1>🛡️ ${t("Administrator", "Administrateur")}</h1></section>
      ${stats([[reports.filter(r => r.type === "lost").length, t("Lost reports", "Objets perdus")], [reports.filter(r => r.type === "found").length, t("Found reports", "Objets trouvés")], [claims.filter(c => c.status === "pending").length, t("Pending claims", "Demandes en attente")], [reports.filter(r => r.type === "found" && r.status === "returned").length, t("Returned", "Restitués")]])}
      <h2>${t("Claims", "Demandes")}</h2>${list(claims, c => `<div class="card"><b>${esc(c.report?.item_name)}</b> · ${esc(c.claimant?.full_name)} (${esc(c.claimant?.phone)}) <span class="tag">${word(c.status)}</span>
        <p>${esc(c.report?.description)}<br>🔑 ${esc(c.evidence)}</p>
        ${c.status === "pending" ? `<button onclick="review(${c.id},'approved')">${t("Approve", "Approuver")}</button><button onclick="review(${c.id},'rejected')">${t("Reject", "Rejeter")}</button>` : ""}</div>`, "—")}
      <h2>${t("Possible matches", "Correspondances possibles")}</h2>${list(matches, m => `<div class="card">${esc(m.lost?.item_name)} ↔ ${esc(m.found?.item_name)} <span class="tag">${m.score}%</span></div>`, "—")}
      <h2>${t("All reports", "Tous les signalements")}</h2><div class="grid">${list(reports, r => card(r, `<p>${esc(r.details)}</p><select onchange="setStatus(${r.id},this.value)">
        ${["open","claimed","returned","rejected"].map(s => `<option value="${s}" ${s === r.status ? "selected" : ""}>${word(s)}</option>`).join("")}</select>`), "—")}</div>
      <h2>${t("Status history", "Historique")}</h2>${list(history, h => `<div class="card">${esc(h.report?.item_name)}: ${word(h.old_status)} → ${word(h.new_status)}</div>`, "—")}`;
  }
};

async function change(table, values, id) {
  await run(db.from(table).update(values).eq("id", id));
  render();
}
const markRead = id => change("notifications", { is_read: true }, id);
const review = (id, status) => change("claims", { status }, id);
const setStatus = (id, status) => change("reports", { status }, id);
async function markSeen(id) {
  await run(db.rpc("mark_claim_seen", { cid: id }));
  render();
}

async function enablePush() {
  if (!("PushManager" in window)) return say(t("Not supported. On iPhone, add the site to your Home Screen.", "Non pris en charge. Sur iPhone, ajoutez le site à l'écran d'accueil."));
  if (await Notification.requestPermission() !== "granted") return say(t("Notifications were not allowed.", "Notifications refusées."));
  await navigator.serviceWorker.register("sw.js");
  const worker = await navigator.serviceWorker.ready;
  const sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
  await run(db.rpc("save_push", { sub: sub.toJSON() }));
  await render();
  say(t("Phone alerts enabled.", "Alertes activées."));
}

async function refreshAlerts() {
  if (!user) { lastCount = 0; return; }
  const head = { count: "exact", head: true };
  const [a, b] = await Promise.all([
    db.from("notifications").select("*", head).eq("user_id", user.id).eq("is_read", false),
    db.from("claims").select("*", head).eq("user_id", user.id).eq("seen", false).neq("status", "pending")
  ]);
  const total = (a.count || 0) + (b.count || 0);
  const link = nav.querySelector('a[href="#dashboard"]');
  if (link) link.textContent = t("Dashboard", "Tableau de bord") + (total ? ` 🔔${total}` : "");
  if (total > lastCount) say(t(`You have ${total} new alert(s).`, `Vous avez ${total} nouvelle(s) alerte(s).`));
  lastCount = total;
}

async function loadUser() {
  user = (await db.auth.getSession()).data.session?.user || null;
  profile = user ? await run(db.from("profiles").select("*").eq("id", user.id).single()) : null;
}

function applySettings() {
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = theme;
  document.getElementById("lang").value = lang;
  const select = document.getElementById("theme");
  const labels = [t("🖥️ Default", "🖥️ Par défaut"), t("☀️ Light", "☀️ Clair"), t("🌙 Dark", "🌙 Sombre")];
  [...select.options].forEach((option, i) => option.textContent = labels[i]);
  select.value = theme;
}

async function render() {
  let [page, arg] = (location.hash.slice(1) || "home").split("/");
  if (!views[page]) page = "home";
  if (!user && ["report", "claim", "dashboard", "admin"].includes(page)) page = "auth";
  applySettings();
  nav.classList.remove("open");
  nav.innerHTML = `<a href="#home">${t("Home", "Accueil")}</a><a href="#browse">${t("Browse", "Parcourir")}</a>` + (user
    ? `<a href="#dashboard">${t("Dashboard", "Tableau de bord")}</a>${profile.role === "admin" ? '<a href="#admin">Admin</a>' : ""}<a href="#" id="out">${t("Logout", "Déconnexion")}</a>`
    : `<a href="#auth">${t("Login", "Connexion")}</a>`);
  if (user) document.getElementById("out").onclick = async e => {
    e.preventDefault();
    const worker = await navigator.serviceWorker?.getRegistration();
    await (await worker?.pushManager?.getSubscription())?.unsubscribe();
    await db.auth.signOut();
    await loadUser();
    location.hash = "home";
    render();
  };
  refreshAlerts();
  app.innerHTML = `<div class="loader"></div>`;
  try { await views[page](arg); }
  catch (err) { console.error(err); app.innerHTML = `<p>${t("Could not load this page.", "Impossible de charger la page.")}</p>`; }
}

document.getElementById("menu").onclick = () => nav.classList.toggle("open");
document.getElementById("lang").onchange = e => { lang = e.target.value; localStorage.setItem("lang", lang); render(); };
document.getElementById("theme").onchange = e => { theme = e.target.value; localStorage.setItem("theme", theme); applySettings(); };
window.addEventListener("hashchange", render);
setInterval(refreshAlerts, 30000);
applySettings();
loadUser().finally(render);