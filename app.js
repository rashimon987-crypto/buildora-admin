"use strict";
const app = document.getElementById("app");
const ADMIN = document.body.dataset.page === "admin"; // admin.html
const CATEGORIES = ["fashion", "grocery", "bakery", "electronics", "mobile", "footwear", "cosmetics", "furniture", "general"];
const rupees = (p) => "₹" + (p / 100).toLocaleString("en-IN");

// html`` escapes every inserted value, so shop and customer text can never run as code.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const html = (parts, ...vals) => new Safe(parts.reduce((out, part, i) => {
  const v = vals[i - 1];
  return out + (Array.isArray(v) ? v.map((x) => (x instanceof Safe ? x : esc(x))).join("") : v instanceof Safe ? v : esc(v)) + part;
}));
const show = (view) => { app.innerHTML = view; };

// "" = main site, a name = that shop, null = invalid address
function shopSlug(host, root) {
  const clean = (h) => h.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const h = clean(host), r = clean(root);
  if (!h.endsWith("." + r)) return "";
  const sub = h.slice(0, -(r.length + 1));
  if (sub === "www") return "";
  return /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(sub) ? sub : null;
}

const C = window.CONFIG;
// Subdomains work only on your own domain. Anywhere else, shops open as ?shop=name.
const rootName = C.ROOT_DOMAIN.replace(/:\d+$/, "");
const onOwnDomain = location.hostname === rootName || location.hostname.endsWith("." + rootName);
const asked = new URLSearchParams(location.search).get("shop");
const slug = shopSlug(location.host, C.ROOT_DOMAIN) || (asked === null ? shopSlug(location.host, C.ROOT_DOMAIN) : /^[a-z0-9-]{3,32}$/.test(asked) ? asked : null);
const siteUrl = (name) => onOwnDomain ? `${location.protocol}//${name}.${C.ROOT_DOMAIN}` : `${location.origin}${location.pathname}?shop=${name}`;
let db;

const friendly = (e) => e.code === "23505" ? "That name or address is already taken."
  : e.code === "23514" ? "Please check the values you entered." : e.message;
const check = ({ data, error }) => { if (error) throw new Error(friendly(error)); return data; };

// Forms use data-do="name"; buttons use data-click="name".
const submits = {}, clicks = {};
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = new FormData(form, e.submitter);
  const buttons = form.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  document.body.classList.add("busy");
  try { await submits[form.dataset.do](data, form); }
  catch (err) { alert(err.message); }
  finally { buttons.forEach((b) => (b.disabled = false)); document.body.classList.remove("busy"); }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-click]");
  if (!b) return;
  const slow = ["logout", "editor", "admin", "back", "closeEditor", "publish"].includes(b.dataset.click);
  if (slow) document.body.classList.add("busy");
  try { await clicks[b.dataset.click](b.dataset); }
  catch (err) { alert(err.message); }
  finally { if (slow) document.body.classList.remove("busy"); }
});

/* ---------- Shop website (subdomain) ---------- */
let store, cart = {}, filter = "", notice = "";

async function loadStore() {
  const find = (cols) => db.from("shops").select(cols).eq("slug", slug).maybeSingle();
  let found = await find("id,name,category,theme_color,design,whatsapp");
  if (found.error) found = await find("id,name,category,theme_color,design");
  if (found.error) found = await find("id,name,category,theme_color"); // upgrade2.sql not run yet
  const shop = check(found);
  if (!shop) return show(html`<div class="card"><h1>Shop not found</h1><p>This shop does not exist or is not published.</p></div>`);
  const categories = check(await db.from("categories").select("id,name").eq("shop_id", shop.id).order("name"));
  const products = check(await db.from("products").select("id,name,price_paise,image_url,category_id")
    .eq("shop_id", shop.id).order("created_at", { ascending: false }));
  await loadTemplates();
  store = { shop, categories, products };
  document.title = shop.name;
  renderStore();
}

// Only the list and total are redrawn, so what the customer typed stays in the form.
function drawCart() {
  const { products, categories } = store;
  const list = products.filter((p) => !filter || p.category_id === filter);
  document.getElementById("list").innerHTML = html`
    <p>${[{ id: "", name: "All" }, ...categories].map((c) =>
      html`<button data-click="filter" data-id="${c.id}" style="opacity:${filter === c.id ? 1 : 0.6}">${c.name}</button> `)}</p>
    <div class="grid">${list.map((p) => html`<div class="card">
      ${p.image_url ? html`<img src="${p.image_url}" alt="${p.name}">` : ""}
      <b>${p.name}</b><div>${rupees(p.price_paise)}</div>
      ${cart[p.id]
        ? html`<div class="row"><button data-click="qty" data-id="${p.id}" data-by="-1">−</button>${cart[p.id]}<button data-click="qty" data-id="${p.id}" data-by="1">+</button></div>`
        : html`<button data-click="qty" data-id="${p.id}" data-by="1">Add</button>`}
    </div>`)}</div>
    ${products.length ? "" : html`<p>Products coming soon.</p>`}`;
  const chosen = products.filter((p) => cart[p.id]);
  document.getElementById("checkout").classList.toggle("hidden", !chosen.length);
  document.getElementById("total").textContent = "Your order: " + rupees(chosen.reduce((s, p) => s + p.price_paise * cart[p.id], 0));
  document.getElementById("notice").textContent = notice;
  document.getElementById("empty").classList.toggle("hidden", !!chosen.length || !!notice);
  cartBadge();
}
clicks.filter = ({ id }) => { filter = id; drawCart(); };
clicks.qty = ({ id, by }) => { cart[id] = Math.min(99, Math.max(0, (cart[id] || 0) + Number(by))); notice = ""; drawCart(); };
submits.order = async (f, form) => {
  const details = { name: f.get("name").trim(), phone: f.get("phone").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""), address: f.get("address").trim() };
  if (details.name.length < 2) throw new Error("Please enter your name.");
  if (!/^[6-9]\d{9}$/.test(details.phone)) throw new Error("Please enter a 10-digit mobile number.");
  if (details.address.length < 8) throw new Error("Please enter the full address: house name, street, place.");
  const items = store.products.filter((p) => cart[p.id]).map((p) => ({ ...p, qty: cart[p.id] }));
  const { data, error } = await db.rpc("place_order", {
    p_slug: slug, p_name: details.name, p_phone: details.phone, p_address: details.address,
    p_items: items.map((i) => ({ product_id: i.id, qty: i.qty })),
  });
  if (error) throw new Error(error.message.startsWith("Too many") ? error.message : "Could not place the order: " + error.message);
  const ref = String(data).slice(0, 8);
  cart = {}; form.reset();
  notice = "Order placed. Reference: " + ref;
  drawCart();
  if (store.shop.whatsapp) {
    const link = whatsappLink(store.shop, items, details, ref);
    document.getElementById("notice").innerHTML = html`<div class="card"><p>Order saved. Reference: ${ref}. Now send it to the shop.</p>
      <a class="btn wa" href="${link}">Send order on WhatsApp</a></div>`;
    location.href = link;
  }
};

/* ---------- Main site: login and dashboard ---------- */
let shopId;

function loginView() {
  if (ADMIN) {
    appTabs(null);
    return show(html`<form data-do="auth" class="card"><h2>Buildora Admin</h2>
      <input name="email" type="email" placeholder="Admin email" required>
      <input name="password" type="password" placeholder="Password" minlength="8" required>
      <button name="mode" value="login">Log in</button></form>`);
  }
  appTabs("guest");
  appManifest("Buildora", "#7c3aed");
  show(html`<div class="hero"><h1>Buildora</h1><p id="tagline">Your own shop website in minutes</p></div>
    <div id="notes"></div>
    <form data-do="auth" class="card">
      <h2>Shop owner login</h2>
      <input name="email" type="email" placeholder="Email" required>
      <input name="password" type="password" placeholder="Password (8+ characters)" minlength="8" required>
      <div class="row"><button name="mode" value="login">Log in</button><button name="mode" value="signup">Sign up</button></div>
      <p><button type="button" data-click="forgot">Forgot password?</button></p>
    </form>`);
  decorateHome();
}
submits.auth = async (f) => {
  const creds = { email: f.get("email"), password: f.get("password") };
  if (f.get("mode") === "signup") {
    const data = check(await db.auth.signUp({ ...creds, options: { emailRedirectTo: location.origin } }));
    if (!data.session) return alert("Check your email to confirm, then log in.");
  } else check(await db.auth.signInWithPassword(creds));
  await dashboard();
};
clicks.forgot = async () => {
  const email = document.querySelector("[name=email]").value.trim();
  if (!email) return alert("Type your email first, then tap Forgot password.");
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
  alert(error ? error.message : "Check your email for the reset link.");
};
function resetView() {
  show(html`<form data-do="newPassword" class="card"><h2>Set a new password</h2>
    <input name="password" type="password" placeholder="New password (8+ characters)" minlength="8" required><button>Save</button></form>`);
}
submits.newPassword = async (f) => {
  check(await db.auth.updateUser({ password: f.get("password") }));
  history.replaceState(null, "", location.pathname);
  alert("Password changed.");
  await dashboard();
};
clicks.logout = async () => {
  try { await db.auth.signOut({ scope: "local" }); }
  finally { location.replace(location.pathname); }
};

async function dashboard() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return loginView();
  if (ADMIN) {
    const { data, error } = await db.rpc("is_admin");
    if (data === true) return adminView();
    return show(html`<div class="card"><p class="error">${error ? "Run upgrade.sql in Supabase first." : "This account is not an admin."}</p>
      <button data-click="logout">Log out</button></div>`);
  }
  const shop = check(await db.from("shops").select("*").eq("owner_id", session.user.id).maybeSingle());
  appManifest("Buildora", "#7c3aed");
  if (!shop) {
    appTabs("guest");
    return show(html`<form data-do="createShop" class="card"><h2>Create your shop</h2>
      <input name="name" placeholder="Shop name" minlength="2" maxlength="80" required>
      <input name="slug" placeholder="Web address, e.g. fashion" pattern="[a-z0-9][a-z0-9\\-]{1,30}[a-z0-9]" required>
      <small>Your site: <b>address</b>.${C.ROOT_DOMAIN} (cannot be changed later)</small>
      <select name="category">${CATEGORIES.map((c) => html`<option>${c}</option>`)}</select>
      <button>Create shop</button></form>`);
  }
  shopId = shop.id;
  // Owners can also read other published shops, so always filter by shop_id.
  const site = siteUrl(shop.slug);
  const [categories, products, orders, billing] = await Promise.all([
    db.from("categories").select("id,name").eq("shop_id", shopId).order("name").then(check),
    db.from("products").select("*").eq("shop_id", shopId).order("created_at", { ascending: false }).then(check),
    db.from("orders").select("*, order_items(product_name,qty)").eq("shop_id", shopId)
      .order("created_at", { ascending: false }).limit(50).then(check),
    billingCard(shopId),
  ]);
  show(html`<div class="row"><h1>${shop.name}</h1><button data-click="logout">Log out</button></div>
    <p data-view="shop">${shop.published ? html`<a href="${site}" target="_blank">${site}</a>` : "Not published yet. Tick Published below."}</p>
    ${shop.suspended ? html`<p data-view="shop" class="error">This shop is suspended by the admin. It is hidden from customers.</p>` : ""}
    ${billing}
    <form data-do="updateShop" data-view="shop" class="card"><h2>Website</h2>
      <input name="name" value="${shop.name}" required>
      ${shop.whatsapp === undefined ? "" : html`<label>WhatsApp number for orders<input name="whatsapp" inputmode="tel" pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10 digits" value="${shop.whatsapp}"></label>`}
            <label><input type="checkbox" name="published" style="width:auto" ${shop.published ? "checked" : ""}> Published</label>
      <div><button>Save</button> <button type="button" data-click="editor">🎨 Design editor</button></div></form>
    <div data-view="products" class="card"><h2>Categories</h2><p>${categories.map((c) => c.name).join(", ") || "None yet"}</p>
      <form data-do="addCategory" class="row"><input name="name" placeholder="New category" required><button>Add category</button></form></div>
    <div data-view="products" class="card"><h2>Products</h2>
      <form data-do="addProduct">
        <input name="name" placeholder="Product name" required>
        <input name="price" type="number" min="1" step="0.01" placeholder="Price in ₹" required>
        <select name="category_id"><option value="">No category</option>${categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>
        <label>Photo (optional)<input name="photo" type="file" accept="image/*"></label>
        <button>Add product</button></form>
      ${products.map((p) => html`<form data-do="updateProduct" class="row">
        <input type="hidden" name="id" value="${p.id}"><b style="flex:1">${p.name}</b>
        <input name="price" type="number" min="1" step="0.01" value="${p.price_paise / 100}" style="width:120px">
        <label><input type="checkbox" name="active" style="width:auto" ${p.active ? "checked" : ""}> Visible</label>
        <button>Save</button></form>`)}</div>
    <div data-view="orders" class="card"><h2>Orders</h2>${orders.length ? "" : html`<p>No orders yet.</p>`}
      ${orders.map((o) => html`<form data-do="orderStatus" class="card">
        <input type="hidden" name="id" value="${o.id}">
        <b>${o.customer_name}</b> · ${o.phone} · ${rupees(o.total_paise)}
        <div>${o.address}</div><div>${o.order_items.map((i) => `${i.product_name} × ${i.qty}`).join(", ")}</div>
        <div class="row"><select name="status" style="width:160px">${["new", "confirmed", "delivered", "cancelled"].map((s) =>
          html`<option ${o.status === s ? "selected" : ""}>${s}</option>`)}</select><button>Update</button></div>
      </form>`)}</div>`);
  app.insertAdjacentHTML("beforeend", String(html`<div data-view="chat" class="card">${chatBox(shopId, "Chat with Buildora")}</div>`));
  appTabs("owner");
  decorateHome();
  refreshChat();
}

const save = async (query) => { check(await query); await dashboard(); };
const paise = (f) => Math.round(Number(f.get("price")) * 100);
submits.createShop = (f) => save(db.from("shops").insert({ slug: f.get("slug").trim().toLowerCase(), name: f.get("name").trim(), category: f.get("category") }));
submits.updateShop = (f) => save(db.from("shops").update({ ...(f.has("whatsapp") ? { whatsapp: f.get("whatsapp").trim() } : {}), name: f.get("name").trim(), published: f.get("published") === "on" }).eq("id", shopId));
submits.addCategory = (f) => save(db.from("categories").insert({ shop_id: shopId, name: f.get("name").trim() }));
submits.addProduct = async (f) => {
  const photo = f.get("photo");
  const image_url = photo && photo.size ? await uploadPhoto(photo) : null;
  await save(db.from("products").insert({ shop_id: shopId, name: f.get("name").trim(), price_paise: paise(f), category_id: f.get("category_id") || null, image_url }));
};
submits.updateProduct = (f) => save(db.from("products").update({ price_paise: paise(f), active: f.get("active") === "on" }).eq("id", f.get("id")).eq("shop_id", shopId));
submits.orderStatus = (f) => save(db.from("orders").update({ status: f.get("status") }).eq("id", f.get("id")).eq("shop_id", shopId));

/* ---------- Subscription ---------- */
const DAY = 86400000;
const day = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// Returns nothing if upgrade.sql has not been run yet, so the dashboard keeps working.
async function billingCard(id) {
  const sub = (await db.from("subscriptions").select("*").eq("shop_id", id).maybeSingle()).data;
  if (!sub) return "";
  const [plans, settings] = await Promise.all([
    db.from("plans").select("*").order("monthly_paise").then(check),
    db.from("settings").select("*").maybeSingle().then(check),
  ]);
  const waiting = (await db.from("payments").select("*").eq("shop_id", id).eq("status", "pending")).data?.length;
  const left = new Date(sub.ends_at) - Date.now();
  const graceEnd = new Date(sub.ends_at).getTime() + settings.grace_days * DAY;
  const warning = left <= 0 && Date.now() >= graceEnd ? "Expired. Your shop website is hidden until you renew. Your data is safe."
    : left <= 0 ? `Expired. Renew before ${day(graceEnd)} to keep your website online.`
    : left < 7 * DAY ? `Renew soon: your plan ends on ${day(sub.ends_at)}.` : "";
  return html`<div data-view="shop" class="card"><h2>Subscription</h2>
    <p>Plan: <b>${plans.find((p) => p.id === sub.plan_id)?.name}</b> · valid until ${day(sub.ends_at)}</p>
    ${warning ? html`<p class="error">${warning}</p>` : ""}
    ${waiting ? html`<p class="card">⏳ Your UPI payment is waiting for admin approval.</p>` : ""}<div id="upibox"></div>
    <div class="grid">${plans.map((p) => html`<div class="card"><b>${p.name}</b><p>${p.features}</p>
      <button data-click="pay" data-plan="${p.id}" data-period="month">${rupees(p.monthly_paise)} / month</button>
      <p></p><button data-click="pay" data-plan="${p.id}" data-period="year">${rupees(p.yearly_paise)} / year</button></div>`)}</div></div>`;
}

async function api(path, body, token) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || "Payment is not set up yet.");
  return out;
}
const loadScript = (src) => new Promise((ok, fail) => {
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = () => fail(new Error("Could not load Razorpay."));
  document.head.append(s);
});
clicks.pay = async ({ plan, period }) => {
  try {
    const { data: { session } } = await db.auth.getSession();
    const order = await api("/api/create-order", { plan_id: plan, period }, session.access_token);
    if (!window.Razorpay) await loadScript("https://checkout.razorpay.com/v1/checkout.js");
    new window.Razorpay({
      key: order.key, order_id: order.order_id, amount: order.amount, currency: "INR",
      name: "Buildora", description: `${order.plan} plan`, prefill: { email: session.user.email },
      handler: async (paid) => {
        try { await api("/api/verify", paid); alert("Payment successful."); await dashboard(); }
        catch (err) { alert(err.message); }
      },
    }).open();
  } catch (err) { alert(err.message); }
};

/* ---------- Platform admin ---------- */
async function adminView() {
  await loadTemplates();
  const plans = check(await db.from("plans").select("*").order("monthly_paise"));
  const settings = check(await db.from("settings").select("*").maybeSingle());
  const shops = check(await db.from("shops").select("*"));
  const subs = check(await db.from("subscriptions").select("*"));
  const payments = check(await db.from("payments").select("*").order("created_at", { ascending: false }).limit(50));
  const name = (id) => shops.find((s) => s.id === id)?.name;
  const extras = await adminExtras(shops, settings);
  show(html`<div class="row"><h1>Buildora Admin</h1><button data-click="logout">Log out</button></div>
    ${plans.map((p) => html`<form data-do="plan" data-view="plans" class="card"><input type="hidden" name="id" value="${p.id}">
      <label>Name<input name="name" value="${p.name}" required></label>
      <label>₹ per month<input name="monthly" type="number" min="1" step="0.01" value="${p.monthly_paise / 100}" required></label>
      <label>₹ per year<input name="yearly" type="number" min="1" step="0.01" value="${p.yearly_paise / 100}" required></label>
      <label>Product limit (empty = unlimited)<input name="limit" type="number" min="1" value="${p.product_limit}"></label>
      <label>Features<input name="features" value="${p.features}"></label><button>Save plan</button></form>`)}
    <form data-do="settings" data-view="plans" class="card">
      <label>Free trial days<input name="trial" type="number" min="0" max="365" value="${settings.trial_days}" required></label>
      <label>Grace days after expiry<input name="grace" type="number" min="0" max="90" value="${settings.grace_days}" required></label>
      <button>Save</button></form>
    <div data-view="shops" class="card"><h2>Shops (${shops.length})</h2>${subs.map((s) => html`<form data-do="sub" class="card">
      <input type="hidden" name="id" value="${s.shop_id}"><b>${name(s.shop_id)}</b>
      <select name="plan">${plans.map((p) => html`<option value="${p.id}" ${p.id === s.plan_id ? "selected" : ""}>${p.name}</option>`)}</select>
      <input name="ends" type="date" value="${s.ends_at.slice(0, 10)}" required><button>Save</button>
      ${suspendButton(shops.find((x) => x.id === s.shop_id))}</form>`)}</div>
    ${settings.disabled_templates ? html`<form data-do="templates" data-view="templates" class="card"><h2>Templates</h2>${Object.keys(TEMPLATES).map((t) =>
      html`<label><input type="checkbox" name="on" value="${t}" style="width:auto" ${settings.disabled_templates.includes(t) ? "" : "checked"}> ${t}</label><br>`)}
      <button>Save templates</button></form>` : ""}
    <div data-view="plans" class="card"><h2>Payments</h2>${payments.map((p) => html`<p>${day(p.created_at)} · ${name(p.shop_id)} · ${rupees(p.amount_paise)} · ${p.status}</p>`)}</div>
    ${extras}`);
  appTabs("admin");
}
const suspendButton = (shop) => shop?.suspended === undefined ? "" :
  html`<button type="button" data-click="suspend" data-id="${shop.id}" data-on="${shop.suspended ? "" : "1"}">${shop.suspended ? "Restore shop" : "Suspend shop"}</button>`;
clicks.suspend = async ({ id, on }) => {
  if (on && !confirm("Hide this shop from customers?")) return;
  const { error } = await db.rpc("admin_suspend", { p_shop: id, p_on: !!on });
  if (error) return alert(error.message);
  await adminView();
};
submits.templates = (f) => {
  const on = f.getAll("on");
  return adminSave(db.from("settings").update({ disabled_templates: Object.keys(TEMPLATES).filter((t) => !on.includes(t)) }).eq("id", true));
};
const adminSave = async (query) => { check(await query); alert("Saved"); await adminView(); };
submits.plan = (f) => adminSave(db.from("plans").update({ name: f.get("name"), monthly_paise: Math.round(f.get("monthly") * 100), yearly_paise: Math.round(f.get("yearly") * 100), product_limit: f.get("limit") ? Number(f.get("limit")) : null, features: f.get("features") }).eq("id", f.get("id")));
submits.settings = (f) => adminSave(db.from("settings").update({ trial_days: Number(f.get("trial")), grace_days: Number(f.get("grace")) }).eq("id", true));
submits.sub = (f) => adminSave(db.from("subscriptions").update({ plan_id: f.get("plan"), ends_at: f.get("ends") + "T23:59:59+05:30" }).eq("shop_id", f.get("id")));

/* ---------- Start ---------- */
addEventListener("DOMContentLoaded", async () => {
  if (new URLSearchParams(location.search).has("preview") && parent !== window) return startPreview();
  if (slug === null) return show(html`<div class="card"><h1>Shop not found</h1></div>`);
  if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) return show(html`<div class="card"><h1>Setup needed</h1><p>Add your Supabase URL and anon key in config.js.</p></div>`);
  if (!window.supabase) return show(html`<div class="card">Could not load. Check your internet and refresh.</div>`);
  if (typeof renderStore !== "function" || typeof appTabs !== "function" || typeof loadTemplates !== "function")
    return show(html`<div class="card error">A website file is missing. Upload design.js, pwa.js, extras.js and the new HTML file.</div>`);
  const recovering = location.hash.includes("type=recovery");
  db = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, slug ? { auth: { persistSession: false } } : {});
  try {
    if (recovering) { await db.auth.getSession(); return resetView(); }
    await (slug ? loadStore() : dashboard());
  }
  catch (err) { show(html`<div class="card error">${err.message}</div>`); }
});
