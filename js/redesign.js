let searchTerm = "", stream = null;
const icon = d => `<svg class="ico" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const stopCamera = () => { stream?.getTracks().forEach(x => x.stop()); stream = null; };
window.addEventListener("hashchange", stopCamera);

function shell(active, content) {
  const links = [
    ["dashboard", t("Dashboard","Tableau de bord"), "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
    ["browse", t("Browse Items","Parcourir"), "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4"],
    ["report/found", t("Report Item","Signaler"), "M12 5v14M5 12h14"],
    ["dashboard/reports", t("My Reports","Mes signalements"), "M6 3h9l4 4v14H6zM9 12h7M9 16h7"],
    ["dashboard/claims", t("My Claims","Mes demandes"), "M4 12l5 5L20 6"],
    ["dashboard/alerts", "Notifications", "M6 17V10a6 6 0 0112 0v7H4h16M10 21h4"],
    ["dashboard/settings", t("Settings","Paramètres"), "M4 7h16M4 17h16M9 4v6M15 14v6"]
  ];
  return `<div class="shell"><aside class="side">${links.map(([href, label, d]) =>
    `<a class="${href === active ? "on" : ""}" href="#${href}">${icon(d)}${label}</a>`).join("")}</aside><section>${content}</section></div>`;
}

views.home = async () => {
  const rows = await run(db.rpc("recent_items"));
  app.innerHTML = `<section class="hero"><div class="art">🎒</div>
    <h1>${t("Lost something?<br>Let’s find it together.","Objet perdu ?<br>Retrouvons-le ensemble.")}</h1>
    <p>${t("Report, search and reconnect with your belongings.","Signalez, cherchez et retrouvez vos affaires.")}</p>
    <form id="s"><input name="q" placeholder="🔍 ${t("Search found items or locations","Chercher un objet ou un lieu")}"></form></section>
    <a class="btn" href="#report/lost">${t("Report Lost","Objet perdu")}</a><a class="btn" href="#report/found">📷 ${t("Report Found","Objet trouvé")}</a>
    <h2>${t("Recent items","Objets récents")}</h2><div class="grid">${list(rows, r => `<div class="card">
      ${r.photo_url ? `<img class="photo" src="${esc(r.photo_url)}" alt="">` : `<div class="photo">📦</div>`}
      <span class="tag">${word(r.type)}</span><h3>${esc(r.item_name)}</h3>📍 ${esc(r.location)}</div>`, t("No items yet.","Aucun objet."))}</div>
    <p><a class="btn" href="#browse">${t("View found items","Voir les objets trouvés")} →</a></p>`;
  document.getElementById("s").onsubmit = e => {
    e.preventDefault();
    searchTerm = e.target.q.value.replace(/[,()%]/g, " ").trim();
    location.hash = "browse";
  };
};

const originalBrowse = views.browse;
views.browse = async () => {
  await originalBrowse();
  if (!searchTerm) return;
  const rows = await run(found().or(`item_name.ilike.%${searchTerm}%,location.ilike.%${searchTerm}%`));
  document.getElementById("results").innerHTML = list(rows, r => card(r, claimButton(r)), t("No matching items.","Aucun résultat."));
  searchTerm = "";
};

views.dashboard = async tab => {
  const mine = table => db.from(table);
  if (tab === "settings") return settingsPage();
  if (tab === "reports") {
    const rows = await run(mine("reports").select("*").eq("user_id", user.id));
    app.innerHTML = shell("dashboard/reports", `<h2>${t("My Reports","Mes signalements")}</h2><div class="grid">${list(rows, r => card(r), "—")}</div>`);
  } else if (tab === "claims") {
    const rows = await run(mine("claims").select("*, report:reports(item_name)").eq("user_id", user.id));
    app.innerHTML = shell("dashboard/claims", `<h2>${t("My Claims","Mes demandes")}</h2>${list(rows, c => `<div class="card"><b>${esc(c.report?.item_name)}</b> <span class="tag">${word(c.status)}</span>
      ${c.status === "approved" ? `<p>${t("Collect it at the designated office with your ID.","Retirez-le au bureau désigné avec votre pièce d'identité.")}</p>` : ""}
      ${c.status !== "pending" && !c.seen ? `<button onclick="markSeen(${c.id})">${t("Mark as read","Marquer comme lu")}</button>` : ""}</div>`, "—")}`);
  } else if (tab === "alerts") {
    const rows = await run(mine("notifications").select("*, item:reports!found_report_id(*)").eq("user_id", user.id).order("created_at", { ascending: false }));
    app.innerHTML = shell("dashboard/alerts", `<h2>Notifications</h2><div class="grid">${list(rows, n => card(n.item, `<p>${n.score}% match</p>${claimButton(n.item)}
      ${n.is_read ? "" : `<button onclick="markRead(${n.id})">${t("Mark as read","Marquer comme lu")}</button>`}`), "—")}</div>`);
  } else {
    const [s, recent] = await Promise.all([
      run(db.rpc("site_stats")),
      run(db.from("reports").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(4))
    ]);
    const max = Math.max(1, ...s.days.flatMap(d => [d.lost, d.found]));
    app.innerHTML = shell("dashboard", `<h1>${justRegistered ? t("Welcome","Bienvenue") : t("Welcome back","Bon retour")}, ${esc(profile.full_name)}! 👋</h1>
      ${stats([[s.lost, t("Lost Items","Objets perdus")], [s.found, t("Found Items","Objets trouvés")], [s.returned, t("Returned","Restitués")], [s.pending, t("Pending Claims","En attente")]])}
      <div class="card"><h3>${t("Report activity (lost / found)","Activité (perdus / trouvés)")}</h3><div class="chart">${s.days.map(d =>
        `<div class="day"><i style="height:${d.lost / max * 100}%" title="${d.lost}"></i><i style="height:${d.found / max * 100}%" title="${d.found}"></i><small>${d.d}</small></div>`).join("")}</div></div>
      <div class="card"><h3>${t("My recent reports","Mes signalements récents")}</h3>${recent.map(r =>
        `<p><b>${esc(r.item_name)}</b> · ${esc(r.location)} <span class="tag">${word(r.type)}</span></p>`).join("") || "—"}</div>`);
    justRegistered = false;
  }
};

async function settingsPage() {
  const sub = await subscription();
  const check = (name, label, on) => `<label class="check">${label}<input type="checkbox" name="${name}" ${on ? "checked" : ""}></label>`;
  app.innerHTML = shell("dashboard/settings", `<h2>${t("Settings","Paramètres")}</h2><form id="f" class="card">
    <label>${t("Full name","Nom complet")}<input name="n" value="${esc(profile.full_name)}" required></label>
    <label>Email<input value="${esc(user.email)}" disabled></label>
    <label>${t("Preferred location","Lieu préféré")}<input name="loc" value="${esc(profile.preferred_location)}"></label>
    ${check("m", t("Match phone alerts","Alertes de correspondance"), profile.notify_match)}
    ${check("c", t("Claim phone alerts","Alertes de demande"), profile.notify_claim)}
    ${check("dark", t("Dark mode","Mode sombre"), theme === "dark")}
    <label>${t("Language","Langue")}<select name="lg"><option value="en">English</option><option value="fr" ${lang === "fr" ? "selected" : ""}>Français</option></select></label>
    <button>${t("Save Changes","Enregistrer")}</button>
    ${sub ? "" : `<button type="button" onclick="enablePush()">${t("Enable phone alerts","Activer les alertes")}</button>`}
    <p><b>${t("Help and support","Aide")}:</b> ${t("Visit the lost and found office with your ID.","Présentez-vous au bureau des objets trouvés avec votre pièce d'identité.")}</p>
    <button type="button" onclick="document.getElementById('out').click()">${t("Sign out","Se déconnecter")}</button></form>`);
  const form = document.getElementById("f");
  const wasDark = form.dark.checked;
  form.onsubmit = async e => {
    e.preventDefault();
    await run(db.rpc("save_settings", { n: form.n.value, loc: form.loc.value, m: form.m.checked, c: form.c.checked }));
    lang = form.lg.value;
    if (form.dark.checked !== wasDark) theme = form.dark.checked ? "dark" : "light";
    localStorage.setItem("lang", lang);
    localStorage.setItem("theme", theme);
    await loadUser();
    await render();
    say(t("Saved.","Enregistré."));
  };
}

const originalReport = views.report;
views.report = async type => type === "found" ? foundForm() : originalReport(type);

function foundForm() {
  let photo = null;
  app.innerHTML = `<h1>${t("Report a found item","Signaler un objet trouvé")}</h1><form id="f" class="two">
    <div class="card"><img id="img" class="preview" alt="" hidden><video id="video" class="preview" autoplay playsinline muted hidden></video>
      <button type="button" id="cap">📷 ${t("Capture Photo","Prendre une photo")}</button>
      <button type="button" id="up">${t("Upload from Gallery","Importer")}</button>
      <button type="button" id="rm" hidden>${t("Remove","Supprimer")}</button>
      <input type="file" id="cam" accept="image/*" capture="environment" hidden><input type="file" id="gal" accept="image/*" hidden></div>
    <div class="card">${field("item_name", t("Item name","Nom de l'objet"), "required")}<select name="category">${catOptions()}</select>
      ${field("colour", t("Colour","Couleur"), "required")}${field("brand", t("Brand","Marque"))}
      ${field("location", t("Location found","Lieu de découverte"), `required value="${esc(profile.preferred_location)}"`)}
      <input type="date" name="event_date" required max="${new Date().toLocaleDateString("en-CA")}">
      <textarea name="description" placeholder="Description" required></textarea>
      <button id="post">${t("Post Found Item","Publier l'objet trouvé")}</button></div></form>`;
  const $ = id => document.getElementById(id);
  const show = file => {
    if (file && (file.size > 5e6 || !file.type.startsWith("image/"))) return say(t("Choose an image under 5 MB.","Image de moins de 5 Mo."));
    stopCamera();
    photo = file;
    $("video").hidden = true;
    $("img").hidden = $("rm").hidden = !file;
    if (file) $("img").src = URL.createObjectURL(file);
    $("cap").textContent = file ? t("Retake","Reprendre") : t("Capture Photo","Prendre une photo");
    $("up").textContent = file ? t("Replace","Remplacer") : t("Upload from Gallery","Importer");
  };
  $("up").onclick = () => $("gal").click();
  $("rm").onclick = () => show(null);
  $("cam").onchange = $("gal").onchange = e => { if (e.target.files[0]) show(e.target.files[0]); e.target.value = ""; };
  $("cap").onclick = async () => {
    const video = $("video");
    if (matchMedia("(pointer: coarse)").matches) return $("cam").click();
    if (stream) {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      return canvas.toBlob(show, "image/jpeg", 0.85);
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true });
      video.srcObject = stream; video.hidden = false; $("img").hidden = true;
      $("cap").textContent = t("Take photo","Capturer");
    } catch { say(t("Camera unavailable. Choose a file.","Caméra indisponible.")); $("gal").click(); }
  };
  $("f").onsubmit = async e => {
    e.preventDefault();
    const row = Object.fromEntries(new FormData(e.target));
    $("post").disabled = true;
    try {
      if (photo) {
        const path = `${user.id}/${Date.now()}.${photo.type.split("/")[1]}`;
        await run(db.storage.from("item-photos").upload(path, photo));
        row.photo_url = db.storage.from("item-photos").getPublicUrl(path).data.publicUrl;
      }
      await run(db.from("reports").insert({ ...row, type: "found", user_id: user.id }));
      location.hash = "home";
      say(t("Found item posted.","Objet publié."));
    } finally { $("post").disabled = false; }
  };
}

render();