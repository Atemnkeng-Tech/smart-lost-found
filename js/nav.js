const drawer = document.getElementById("drawer");
const shade = document.getElementById("shade");
const openMenu = open => [drawer, shade].forEach(el => el.classList.toggle("open", open));
document.getElementById("menu").onclick = () => openMenu(true);
shade.onclick = () => openMenu(false);

function buildNav() {
  const count = nav.textContent.match(/🔔\d+/)?.[0] || "";
  const page = location.hash.slice(1).split("/")[0] || "home";
  const links = [["home", t("Home","Accueil")], ["browse", t("Browse","Parcourir")], ["report", t("Report Item","Signaler")],
    ["dashboard", t("Dashboard","Tableau de bord")], ["settings", `${t("Settings","Paramètres")} ${count}`]];
  if (profile?.role === "admin") links.push(["admin", "Admin"]);
  links.push(user ? ["logout", t("Logout","Déconnexion")] : ["auth", t("Login","Connexion")]);
  drawer.innerHTML = links.map(([href, label]) => `<a class="${href === page ? "on" : ""}" href="#${href}">${label}</a>`).join("");
}
drawer.onclick = e => {
  const link = e.target.closest("a");
  if (!link) return;
  openMenu(false);
  if (link.hash === "#logout") { e.preventDefault(); document.getElementById("out")?.click(); }
};
new MutationObserver(buildNav).observe(nav, { childList: true, subtree: true });

const baseShell = shell;
shell = (active, content) => baseShell(active, content)
  .replace(/<a class="[^"]*" href="#dashboard\/alerts">[\s\S]*?<\/a>/, "")
  .replace('href="#dashboard/settings"', 'href="#settings"');

const reportForms = views.report;
views.report = async type => {
  if (type) return reportForms(type);
  app.innerHTML = `<h1>${t("Report an item","Signaler un objet")}</h1>
    <a class="btn" href="#report/lost">${t("I lost something","J'ai perdu un objet")}</a>
    <a class="btn" href="#report/found">📷 ${t("I found something","J'ai trouvé un objet")}</a>`;
};
views.settings = async () => user ? settingsPage() : views.auth();

settingsPage = async function () {
  const [sub, notes, claims] = await Promise.all([
    subscription(),
    run(db.from("notifications").select("*, item:reports!found_report_id(*)").eq("user_id", user.id).order("created_at", { ascending: false })),
    run(db.from("claims").select("*, report:reports(item_name)").eq("user_id", user.id).neq("status", "pending"))
  ]);
  const option = (value, label, current) => `<option value="${value}" ${value === current ? "selected" : ""}>${label}</option>`;
  const check = (name, label, on) => `<label class="check">${label}<input type="checkbox" name="${name}" ${on ? "checked" : ""}></label>`;
  app.innerHTML = shell("dashboard/settings", `<h1>${t("Settings","Paramètres")}</h1><form id="f" class="card">
    <h3>${t("Profile","Profil")}</h3>
    <label>${t("Full name","Nom complet")}<input name="n" value="${esc(profile.full_name)}" required></label>
    <label>Email<input value="${esc(user.email)}" disabled></label>
    <label>${t("Preferred location","Lieu préféré")}<input name="loc" value="${esc(profile.preferred_location)}"></label>
    <h3>${t("Preferences","Préférences")}</h3>
    <label>${t("Language","Langue")}<select name="lg">${option("en","English",lang)}${option("fr","Français",lang)}</select></label>
    <label>${t("Theme","Thème")}<select name="th">${option("default",t("Default","Par défaut"),theme)}${option("light",t("Light","Clair"),theme)}${option("dark",t("Dark","Sombre"),theme)}</select></label>
    ${check("m", t("Match phone alerts","Alertes de correspondance"), profile.notify_match)}
    ${check("c", t("Claim phone alerts","Alertes de demande"), profile.notify_claim)}
    <button>${t("Save Changes","Enregistrer")}</button>
    ${sub ? "" : `<button type="button" onclick="enablePush()">${t("Enable phone alerts","Activer les alertes")}</button>`}
    <p>${t("Help: visit the lost and found office with your ID.","Aide : présentez-vous au bureau des objets trouvés avec votre pièce d'identité.")}</p></form>
    <h2>Notifications</h2>
    ${claims.map(c => `<div class="card">${esc(c.report?.item_name)}: <span class="tag">${word(c.status)}</span>
      ${c.seen ? "" : `<button onclick="markSeen(${c.id})">${t("Mark as read","Marquer comme lu")}</button>`}</div>`).join("")}
    <div class="grid">${notes.map(n => card(n.item, `<p>${n.score}% match</p>${claimButton(n.item)}
      ${n.is_read ? "" : `<button onclick="markRead(${n.id})">${t("Mark as read","Marquer comme lu")}</button>`}`)).join("")}</div>
    ${notes.length || claims.length ? "" : `<p>${t("No notifications yet.","Aucune notification.")}</p>`}`);
  const form = document.getElementById("f");
  form.onsubmit = async e => {
    e.preventDefault();
    await run(db.rpc("save_settings", { n: form.n.value, loc: form.loc.value, m: form.m.checked, c: form.c.checked }));
    lang = form.lg.value;
    theme = form.th.value;
    localStorage.setItem("lang", lang);
    localStorage.setItem("theme", theme);
    await loadUser();
    await render();
    say(t("Saved.","Enregistré."));
  };
};

buildNav();
render();