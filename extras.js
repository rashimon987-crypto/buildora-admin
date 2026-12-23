"use strict";
// Admin-made templates, platform settings and the owner <-> admin chat.

async function loadTemplates() {
  const { data } = await db.from("templates").select("*"); // empty until upgrade5.sql is run
  const color = (v, f) => (/^#[0-9a-f]{6}$/i.test(v) ? v : f);
  const pick = (v, list) => (list.includes(v) ? v : list[0]);
  for (const t of data || []) {
    const c = t.config;
    if (!/^[a-z0-9-]{2,30}$/.test(t.id) || BUILT_IN.includes(t.id)) continue;
    TEMPLATES[t.id] = { ...tpl(color(c.primary, "#7c3aed"), color(c.accent, "#f59e0b"), color(c.bg, "#faf7ff"), pick(c.font, FONTS),
      pick(c.buttons, CHOICES.buttons), pick(c.hero, CHOICES.hero), pick(c.card, CHOICES.card),
      String(c.icon || "🛍️").slice(0, 4), String(c.tagline || "").slice(0, 80)), custom: true };
  }
}

/* ---------- Main page settings ---------- */
async function decorateHome() {
  const { data: s } = await db.from("settings").select("id,tagline,brand_color,announcement,support_whatsapp,allow_new_shops").maybeSingle();
  if (!s || s.tagline === undefined) return;
  document.documentElement.style.setProperty("--brand", s.brand_color);
  const line = document.getElementById("tagline");
  if (line) line.textContent = s.tagline;
  const box = document.getElementById("notes");
  const sup = document.getElementById("support");
  if (sup && s.support_whatsapp) sup.innerHTML = html`<a href="https://wa.me/91${s.support_whatsapp}">WhatsApp support</a>`;
  if (box) box.innerHTML = html`${s.announcement ? html`<p class="card">📢 ${s.announcement}</p>` : ""}
    ${s.allow_new_shops ? "" : html`<p class="error">New shop registration is closed for now.</p>`}
    ${s.support_whatsapp ? html`<p><a class="btn wa" href="https://wa.me/91${s.support_whatsapp}" target="_blank">Buildora support on WhatsApp</a></p>` : ""}`;
}

/* ---------- Chat ---------- */
let chatShop = null;
const chatBox = (id, title) => html`<h2>💬 ${title}</h2><div id="chatlog" data-shop="${id}">Loading…</div>
  <form data-do="send" class="row"><input type="hidden" name="shop" value="${id}">
    <input name="body" placeholder="Type a message" maxlength="1000" autocomplete="off" required style="flex:1;width:auto"><button>Send</button></form>`;

async function refreshChat() {
  const log = document.getElementById("chatlog");
  if (!log || !log.offsetParent) return; // chat tab is not open
  const { data, error } = await db.from("messages").select("*").eq("shop_id", log.dataset.shop).order("id", { ascending: false }).limit(100);
  if (error) return (log.textContent = "Chat is not set up yet (run upgrade5.sql).");
  const view = String(html`${data.length ? "" : html`<p>No messages yet.</p>`}${[...data].reverse().map((m) =>
    html`<div class="msg ${m.from_admin === ADMIN ? "mine" : ""}">${m.body}<small>${new Date(m.created_at || Date.now()).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</small></div>`)}`);
  if (log.dataset.view !== view) { log.innerHTML = view; log.dataset.view = view; log.scrollTop = log.scrollHeight; }
}
setInterval(() => { if (!document.hidden && db) refreshChat(); }, 5000);
clicks.tab = ({ id }) => { document.body.dataset.tab = id; appTabs(tabMode); scrollTo(0, 0); refreshChat(); };
submits.send = async (f, form) => {
  check(await db.from("messages").insert({ shop_id: f.get("shop"), from_admin: ADMIN, body: f.get("body").trim() }));
  form.querySelector("[name=body]").value = "";
  await refreshChat();
};

/* ---------- Admin: chat list, templates, platform settings ---------- */
async function adminExtras(shops, settings) {
  const upi = await upiAdmin(shops, settings);
  const messages = (await db.from("messages").select("*").order("id", { ascending: false }).limit(300)).data;
  if (!messages || settings.tagline === undefined) return html`${upi}<div class="card error">Run upgrade5.sql to get templates, settings and chat.</div>`;
  const latest = new Map();
  for (const m of messages) if (!latest.has(m.shop_id)) latest.set(m.shop_id, m);
  const ordered = [...shops].sort((a, b) => (latest.get(b.id)?.id || 0) - (latest.get(a.id)?.id || 0));
  const field = (label, control) => html`<label>${label}${control}</label>`;
  const select = (name, list) => html`<select name="${name}">${list.map((v) => html`<option>${v}</option>`)}</select>`;
  return html`${upi}
    <div data-view="chat" class="card">${chatShop ? chatBox(chatShop, shops.find((s) => s.id === chatShop)?.name) : html`<h2>Chats</h2><p>Choose a shop.</p>`}</div>
    <div data-view="chat" class="card">${ordered.map((s) => {
      const m = latest.get(s.id);
      return html`<p><button data-click="openChat" data-id="${s.id}">${s.name}</button> ${m && !m.from_admin ? "🔴 " : ""}${m ? m.body.slice(0, 60) : ""}</p>`;
    })}</div>
    <form data-do="template" data-view="templates" class="card"><h2>New template</h2>
      <small>Saving with the same name updates that template.</small>
      ${field("Name (small letters)", html`<input name="id" pattern="[a-z0-9\\-]{2,30}" placeholder="e.g. jewellery" required>`)}
      ${field("Main colour", html`<input type="color" name="primary" value="#7c3aed">`)}
      ${field("Second colour", html`<input type="color" name="accent" value="#f59e0b">`)}
      ${field("Background", html`<input type="color" name="bg" value="#ffffff">`)}
      ${field("Font", select("font", FONTS))}${field("Buttons", select("buttons", CHOICES.buttons))}
      ${field("Banner layout", select("hero", CHOICES.hero))}${field("Card style", select("card", CHOICES.card))}
      ${field("Icon (emoji)", html`<input name="icon" maxlength="4" value="💍">`)}
      ${field("Banner line", html`<input name="tagline" maxlength="80">`)}
      <button>Save template</button></form>
    <div data-view="templates" class="card"><h2>Your templates</h2>${Object.keys(TEMPLATES).filter((t) => TEMPLATES[t].custom).map((t) =>
      html`<p>${TEMPLATES[t].icon} ${t} <button data-click="removeTemplate" data-id="${t}">Delete</button></p>`)}</div>
    <form data-do="platform" data-view="settings" class="card"><h2>Platform settings</h2>
      ${field("Main page line", html`<input name="tagline" maxlength="120" value="${settings.tagline}">`)}
      ${field("Brand colour", html`<input type="color" name="brand_color" value="${settings.brand_color}">`)}
      ${field("Announcement", html`<textarea name="announcement" maxlength="300">${settings.announcement}</textarea>`)}
      ${field("Support WhatsApp", html`<input name="support_whatsapp" pattern="[6-9][0-9]{9}" maxlength="10" value="${settings.support_whatsapp}">`)}
      <label><input type="checkbox" name="allow_new_shops" style="width:auto" ${settings.allow_new_shops ? "checked" : ""}> Allow new shops</label>
      <div><button>Save settings</button></div></form>`;
}
clicks.openChat = async ({ id }) => { chatShop = id; await adminView(); refreshChat(); };
submits.template = (f) => {
  const { id, ...config } = Object.fromEntries(f);
  if (BUILT_IN.includes(id)) throw new Error("That name is a built-in template. Choose another.");
  return adminSave(db.from("templates").upsert({ id, config }));
};
clicks.removeTemplate = async ({ id }) => {
  if (!confirm(`Delete the ${id} template? Shops using it switch to their category template.`)) return;
  check(await db.from("templates").delete().eq("id", id));
  delete TEMPLATES[id];
  await adminView();
};
submits.platform = (f) => adminSave(db.from("settings").update({ tagline: f.get("tagline"), brand_color: f.get("brand_color"),
  announcement: f.get("announcement").trim(), support_whatsapp: f.get("support_whatsapp").trim(), allow_new_shops: f.has("allow_new_shops") }).eq("id", true));

/* ---------- Direct UPI payment (used while the admin has set a UPI ID) ---------- */
const razorpayPay = clicks.pay;
clicks.pay = async (data) => {
  const { data: settings } = await db.from("settings").select("*").maybeSingle();
  if (!settings?.upi_id) return razorpayPay(data);
  const plan = check(await db.from("plans").select("*").eq("id", data.plan).maybeSingle());
  const paise = data.period === "year" ? plan.yearly_paise : plan.monthly_paise;
  const link = "upi://pay?" + new URLSearchParams({ pa: settings.upi_id, pn: "Buildora", am: (paise / 100).toFixed(2), cu: "INR", tn: `Buildora ${plan.name}` }).toString().replace(/\+/g, "%20");
  const box = document.getElementById("upibox");
  box.innerHTML = html`<div class="card"><h2>Pay ${rupees(paise)} (${plan.name}, ${data.period})</h2>
    <p><a class="btn wa" href="${link}">Open UPI app</a></p>
    <p>Or pay to this UPI ID: <b>${settings.upi_id}</b> <button type="button" data-click="copyUpi" data-id="${settings.upi_id}">Copy</button></p>
    <form data-do="utr"><input type="hidden" name="plan" value="${plan.id}"><input type="hidden" name="period" value="${data.period}">
      <label>After paying, enter the 12-digit UTR / reference number<input name="utr" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" required></label>
      <button>I have paid</button></form></div>`;
  box.scrollIntoView({ behavior: "smooth" });
};
clicks.copyUpi = async ({ id }) => { await navigator.clipboard?.writeText(id); alert("UPI ID: " + id); };
submits.utr = async (f) => {
  check(await db.rpc("submit_upi", { p_plan: f.get("plan"), p_period: f.get("period"), p_utr: f.get("utr").trim() }));
  alert("Sent for approval. Your plan starts once the admin checks the payment.");
  await dashboard();
};
async function upiAdmin(shops, settings) {
  if (settings.upi_id === undefined) return html`<div data-view="plans" class="card error">Run upgrade6.sql to accept UPI payments.</div>`;
  const pending = check(await db.from("payments").select("*").eq("status", "pending").order("created_at"));
  return html`<div data-view="plans" class="card"><h2>UPI payments waiting (${pending.length})</h2>
    <p>Check your bank or UPI app for the UTR and amount before approving.</p>
    ${pending.map((p) => html`<div class="card"><b>${shops.find((s) => s.id === p.shop_id)?.name}</b> · ${p.plan_id} (${p.period}) · ${rupees(p.amount_paise)}<br>UTR: <b>${p.utr}</b>
      <div class="row"><button data-click="review" data-id="${p.id}" data-ok="1">Approve</button><button data-click="review" data-id="${p.id}" data-ok="">Reject</button></div></div>`)}</div>
    <form data-do="upi" data-view="plans" class="card"><h2>Your UPI ID</h2>
      <input name="upi_id" placeholder="name@bank" value="${settings.upi_id}"><small>Leave empty to use Razorpay.</small><div><button>Save UPI ID</button></div></form>`;
}
clicks.review = async ({ id, ok }) => {
  if (!confirm(ok ? "Did you receive this money? Approve?" : "Reject this payment?")) return;
  check(await db.rpc("review_upi", { p_payment: id, p_ok: !!ok }));
  await adminView();
};
submits.upi = (f) => adminSave(db.from("settings").update({ upi_id: f.get("upi_id").trim() }).eq("id", true));
