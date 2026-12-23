"use strict";
const app = document.getElementById("app");
const ADMIN = document.body.dataset.page === "admin"; // admin.html
const CATEGORIES = ["fashion", "grocery", "bakery", "electronics", "mobile", "footwear", "cosmetics", "furniture", "jewellery", "toys", "pharmacy", "books", "sports", "pets", "gifts", "general"];
const ORDER_STATUSES = ["new", "confirmed", "packed", "shipped", "delivered", "cancelled"];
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
let slug = shopSlug(location.host, C.ROOT_DOMAIN) || (asked === null ? shopSlug(location.host, C.ROOT_DOMAIN) : /^[a-z0-9-]{3,32}$/.test(asked) ? asked : null);
const siteUrl = (name) => onOwnDomain ? `${location.protocol}//${name}.${C.ROOT_DOMAIN}` : `${location.origin}${location.pathname}?shop=${name}`;
const adminSite = (name) => onOwnDomain ? siteUrl(name) : C.MAIN_SITE_URL ? `${C.MAIN_SITE_URL.replace(/\/$/, "")}/?shop=${name}` : "";
let db, firstPay = false, planInfo = { canDomain: false, domainPlans: "" };
// Monthly price for this shop: the first-month offer applies only until the first paid payment.
const monthPrice = (p) => (firstPay && p.intro_paise ? p.intro_paise : p.monthly_paise);
const priceFor = (p, period) => (period === "year" ? p.yearly_paise : monthPrice(p));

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
let store, cart = {}, notice = "";

async function loadStore() {
  const find = (cols) => db.from("shops").select(cols).eq("slug", slug).maybeSingle();
  let found = await find("id,name,category,theme_color,design,whatsapp");
  if (found.error) found = await find("id,name,category,theme_color,design");
  if (found.error) found = await find("id,name,category,theme_color"); // upgrade2.sql not run yet
  const shop = check(found);
  if (!shop) return show(html`<div class="card"><h1>Shop not found</h1><p>This shop does not exist or is not published.</p></div>`);
  const categories = check(await db.from("categories").select("*").eq("shop_id", shop.id).order("name"));
  const products = check(await db.from("products").select("*").eq("shop_id", shop.id).order("created_at", { ascending: false }));
  await loadTemplates();
  if (typeof refreshMe === "function") await refreshMe();
  store = { shop, categories, products };
  document.title = shop.name;
  renderStore();
}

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
  if (typeof landingView === "function") return landingView();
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
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + location.search });
  alert(error ? error.message : "Check your email for the reset link.");
};
function resetView() {
  show(html`<form data-do="newPassword" class="card"><h2>Set a new password</h2>
    <input name="password" type="password" placeholder="New password (8+ characters)" minlength="8" required><button>Save</button></form>`);
}
submits.newPassword = async (f) => {
  check(await db.auth.updateUser({ password: f.get("password") }));
  history.replaceState(null, "", location.pathname + location.search);
  alert("Password changed.");
  await (slug ? loadStore() : dashboard());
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
      <select name="category">${CATEGORIES.map((c) => html`<option ${c === (typeof chosenTemplate === "function" && chosenTemplate()) ? "selected" : ""}>${c}</option>`)}</select>
      <label><input type="checkbox" name="samples" style="width:auto" checked> Add sample products (you can edit or hide them)</label>
      <button>Create shop</button></form>`);
  }
  shopId = shop.id;
  // Owners can also read other published shops, so always filter by shop_id.
  const site = shop.custom_domain && shop.domain_status === "active" ? "https://" + shop.custom_domain : siteUrl(shop.slug);
  const [categories, products, orders, billing] = await Promise.all([
    db.from("categories").select("id,name").eq("shop_id", shopId).order("name").then(check),
    db.from("products").select("*").eq("shop_id", shopId).order("created_at", { ascending: false }).then(check),
    db.from("orders").select("*, order_items(*)").eq("shop_id", shopId)
      .order("created_at", { ascending: false }).limit(50).then(check),
    billingCard(shopId),
  ]);
  const newOrders = orders.filter((o) => o.status === "new").length;
  show(html`<div class="dashhead"><div class="row"><div><small>Welcome back 👋</small><h1>${shop.name}</h1></div><button class="glass" data-click="logout">Log out</button></div>
      <p><span class="live ${shop.published && !shop.suspended ? "on" : ""}">${shop.published && !shop.suspended ? "● Live" : "● Not live"}</span></p>
      <div data-view="shop">${shop.published ? html`<a class="btn light" href="${site}" target="_blank">🌐 Open my shop</a> <button type="button" class="glass" data-click="copy" data-url="${site}">🔗 Copy link</button>
        <p class="sitelink">${site}</p>` : html`<p>Your shop is not published yet. Tick <b>Published</b> below and press Save.</p>`}</div>
      <div class="stats" data-view="shop"><div class="stat s1"><b>${products.length}</b><small>Products</small></div><div class="stat s2"><b>${categories.length}</b><small>Categories</small></div>
        <div class="stat s3"><b>${orders.length}</b><small>Orders</small></div><div class="stat s4"><b>${newOrders}</b><small>New orders</small></div></div></div>
    ${shop.suspended ? html`<p data-view="shop" class="error">This shop is suspended by the admin. It is hidden from customers.</p>` : ""}
    ${billing}
    <form data-do="updateShop" data-view="shop" class="card c-violet"><h2>🌐 Website</h2>
      <input name="name" value="${shop.name}" required>
      ${shop.whatsapp === undefined ? "" : html`<label>WhatsApp number for orders<input name="whatsapp" inputmode="tel" pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10 digits" value="${shop.whatsapp}"></label>`}
            <label><input type="checkbox" name="published" style="width:auto" ${shop.published ? "checked" : ""}> Published</label>
      <div><button>Save</button> <button type="button" data-click="editor">🎨 Design editor</button></div></form>
    ${domainCard(shop)}
    <div data-view="products" class="card c-pink"><h2>🗂️ Categories</h2><p>${categories.map((c) => c.name).join(", ") || "None yet"}</p>
      <form data-do="addCategory"><input name="name" placeholder="New category" required>
        <label>Round photo (optional)<input name="photo" type="file" accept="image/*"></label><button>Add category</button></form>
      ${categories.map((c) => html`<form data-do="catPhoto" class="row"><input type="hidden" name="id" value="${c.id}">
        <b style="flex:1">${c.name}</b>${c.image_url ? html`<img src="${c.image_url}" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover">` : ""}
        <input name="photo" type="file" accept="image/*" style="width:auto" required><button>Save photo</button>
        <button type="button" data-click="deleteCategory" data-id="${c.id}">Delete</button></form>`)}</div>
    <div data-view="products" class="card c-amber"><h2>📦 Products</h2>
      <form data-do="addProduct">
        <input name="name" placeholder="Product name" required>
        <input name="price" type="number" min="1" step="0.01" placeholder="Selling price in ₹" required>
        <input name="mrp" type="number" min="1" step="0.01" placeholder="Original price (MRP) in ₹, optional">
        <input name="sizes" placeholder="Sizes, optional: S,M,L,XL" maxlength="100">
        <input name="colors" placeholder="Colours, optional: black,white,red" maxlength="150">
        <select name="category_id"><option value="">No category</option>${categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>
        <label>Photo (optional)<input name="photo" type="file" accept="image/*"></label>
        <button>Add product</button></form>
      ${products.map((p) => html`<form data-do="updateProduct" class="row">
        <input type="hidden" name="id" value="${p.id}"><b style="flex:1">${p.name}</b>
        <input name="price" type="number" min="1" step="0.01" value="${p.price_paise / 100}" style="width:110px" title="Selling price">
        ${p.mrp_paise === undefined ? "" : html`<input name="mrp" type="number" min="1" step="0.01" value="${p.mrp_paise ? p.mrp_paise / 100 : ""}" placeholder="MRP" style="width:100px" title="Original price">
        <input name="sizes" value="${(p.sizes || []).join(",")}" placeholder="Sizes" style="width:130px"><input name="colors" value="${(p.colors || []).join(",")}" placeholder="Colours" style="width:150px">`}
        <label><input type="checkbox" name="active" style="width:auto" ${p.active ? "checked" : ""}> Visible</label>
        <button>Save</button> <button type="button" data-click="deleteProduct" data-id="${p.id}">Delete</button></form>`)}</div>
    <div data-view="orders" class="card c-green"><h2>🧾 Orders</h2>${orders.length ? "" : html`<p>No orders yet.</p>`}
      ${orders.map((o) => html`<form data-do="orderStatus" class="card ocard">
        <input type="hidden" name="id" value="${o.id}">
        <div class="row"><b>${o.customer_name}</b><span class="stchip st-${o.status}">${o.status}</span></div>
        <small>#${o.id.slice(0, 8)} · ${new Date(o.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small>
        <div>📞 ${o.phone} · <b>${rupees(o.total_paise)}</b></div>
        <div>📍 ${o.address}</div><div>${o.order_items.map((i) => `${i.product_name}${i.variant ? ` (${i.variant})` : ""} × ${i.qty}`).join(", ")}</div>
        <div class="row"><select name="status" style="width:160px">${ORDER_STATUSES.map((s) =>
          html`<option ${o.status === s ? "selected" : ""}>${s}</option>`)}</select><button>Update</button>
          <a class="btn wa" target="_blank" href="${`https://wa.me/91${o.phone}?text=${encodeURIComponent(`Hi ${o.customer_name}, your order #${o.id.slice(0, 8)} from ${shop.name} is now: ${o.status}.`)}`}">💬 Tell customer</a></div>
      </form>`)}</div>`);
  app.insertAdjacentHTML("beforeend", String(html`<div data-view="chat" class="card c-sky">${chatBox(shopId, "Chat with Buildora")}</div>`));
  appTabs("owner");
  decorateHome();
  refreshChat();
}

const save = async (query) => { check(await query); await dashboard(); };
clicks.copy = async ({ url }) => {
  try { await navigator.clipboard.writeText(url); alert("Link copied. Share it on WhatsApp!"); } catch { prompt("Copy this link:", url); }
};
clicks.deleteProduct = async ({ id }) => {
  if (!confirm("Delete this product?")) return;
  check(await db.from("products").delete().eq("id", id).eq("shop_id", shopId));
  await dashboard();
};
const paise = (f) => Math.round(Number(f.get("price")) * 100);
submits.createShop = async (f) => {
  const row = check(await db.from("shops").insert({ slug: f.get("slug").trim().toLowerCase(), name: f.get("name").trim(), category: f.get("category") }).select("id").maybeSingle());
  if (f.get("samples") && row && DEMO_DATA[f.get("category")]) await addSamples(row.id, f.get("category"));
  await dashboard();
};
submits.updateShop = (f) => save(db.from("shops").update({ ...(f.has("whatsapp") ? { whatsapp: f.get("whatsapp").trim() } : {}), name: f.get("name").trim(), published: f.get("published") === "on" }).eq("id", shopId));
const list = (v) => String(v || "").split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean).slice(0, 12);
const rupeesToPaise = (v) => (v === "" || v == null ? null : Math.round(Number(v) * 100));
const variantFields = (f) => (f.has("sizes") ? { mrp_paise: rupeesToPaise(f.get("mrp")), sizes: list(f.get("sizes")), colors: list(f.get("colors")) } : {});
const optionalPhoto = async (f) => { const p = f.get("photo"); return p && p.size ? uploadPhoto(p) : null; };
submits.addCategory = async (f) => {
  const image_url = await optionalPhoto(f);
  await save(db.from("categories").insert({ shop_id: shopId, name: f.get("name").trim(), ...(image_url ? { image_url } : {}) }));
};
submits.catPhoto = async (f) => save(db.from("categories").update({ image_url: await optionalPhoto(f) }).eq("id", f.get("id")).eq("shop_id", shopId));
clicks.deleteCategory = async ({ id }) => {
  if (!confirm("Delete this category? Its products stay, without a category.")) return;
  check(await db.from("categories").delete().eq("id", id).eq("shop_id", shopId));
  await dashboard();
};
submits.addProduct = async (f) => {
  const image_url = await optionalPhoto(f);
  await save(db.from("products").insert({ shop_id: shopId, name: f.get("name").trim(), price_paise: paise(f), category_id: f.get("category_id") || null, image_url, ...variantFields(f) }));
};
submits.updateProduct = (f) => save(db.from("products").update({ price_paise: paise(f), active: f.get("active") === "on", ...variantFields(f) }).eq("id", f.get("id")).eq("shop_id", shopId));
submits.orderStatus = (f) => save(db.from("orders").update({ status: f.get("status") }).eq("id", f.get("id")).eq("shop_id", shopId));

/* ---------- Subscription ---------- */
const DAY = 86400000;
const day = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// Returns nothing if upgrade.sql has not been run yet, so the dashboard keeps working.
const DOMAIN_CHIP = { requested: ["confirmed", "Waiting for activation"], active: ["delivered", "Active ✔"], rejected: ["cancelled", "Not accepted"] };
const domainCard = (shop) => shop.custom_domain === undefined ? "" : html`<form data-do="domain" data-view="shop" class="card c-sky"><h2>🔗 Your own web address</h2>
  ${!planInfo.canDomain ? html`<p>Use your own domain like <b>www.myshop.com</b> on the <b>${planInfo.domainPlans}</b> plan.</p>` : html`
    <input name="domain" placeholder="www.myshop.com" value="${shop.custom_domain || ""}" autocapitalize="none">
    ${shop.custom_domain ? html`<p>Status: <span class="stchip st-${DOMAIN_CHIP[shop.domain_status]?.[0]}">${DOMAIN_CHIP[shop.domain_status]?.[1]}</span></p>` : ""}
    <small>1) Buy a domain (GoDaddy, Hostinger, etc.). 2) In its DNS settings add a <b>CNAME</b> record: name <b>www</b>, value <b>cname.vercel-dns.com</b>. 3) Save it here. We activate it within a day. If something is different, we will message you in Chat.</small>
    <div><button>Save domain</button> ${shop.custom_domain ? html`<button type="button" data-click="removeDomain">Remove</button>` : ""}</div>`}</form>`;
submits.domain = async (f) => { check(await db.rpc("request_domain", { p_domain: f.get("domain") })); await dashboard(); };
clicks.removeDomain = async () => { if (!confirm("Remove your domain?")) return; check(await db.rpc("request_domain", { p_domain: "" })); await dashboard(); };

async function billingCard(id) {
  const sub = (await db.from("subscriptions").select("*").eq("shop_id", id).maybeSingle()).data;
  if (!sub) return "";
  const [plans, settings] = await Promise.all([
    db.from("plans").select("*").order("monthly_paise").then(check),
    db.from("settings").select("*").maybeSingle().then(check),
  ]);
  const waiting = (await db.from("payments").select("*").eq("shop_id", id).eq("status", "pending")).data?.length;
  firstPay = !(await db.from("payments").select("id").eq("shop_id", id).eq("status", "paid").limit(1)).data?.length;
  planInfo = { canDomain: !!plans.find((p) => p.id === sub.plan_id)?.custom_domain, domainPlans: plans.filter((p) => p.custom_domain).map((p) => p.name).join(" / ") || "higher" };
  const left = new Date(sub.ends_at) - Date.now();
  const graceEnd = new Date(sub.ends_at).getTime() + settings.grace_days * DAY;
  const warning = left <= 0 && Date.now() >= graceEnd ? "Expired. Your shop website is hidden until you renew. Your data is safe."
    : left <= 0 ? `Expired. Renew before ${day(graceEnd)} to keep your website online.`
    : left < 7 * DAY ? `Renew soon: your plan ends on ${day(sub.ends_at)}.` : "";
  return html`<div data-view="shop" class="card c-blue"><h2>💳 Subscription</h2>
    <p>Plan: <b>${plans.find((p) => p.id === sub.plan_id)?.name}</b> · valid until ${day(sub.ends_at)}</p>
    ${warning ? html`<p class="error">${warning}</p>` : ""}
    ${waiting ? html`<p class="card">⏳ Your UPI payment is waiting for admin approval.</p>` : ""}<div id="upibox"></div>
    <div class="grid">${plans.map((p) => html`<div class="card"><b>${p.name}</b><p>${p.features}</p>
      ${firstPay && p.intro_paise ? html`<p class="offerchip">🎉 First month only ${rupees(p.intro_paise)}!</p>` : ""}
      <button data-click="pay" data-plan="${p.id}" data-period="month">${firstPay && p.intro_paise ? `${rupees(p.intro_paise)} first month` : `${rupees(p.monthly_paise)} / month`}</button>
      ${firstPay && p.intro_paise ? html`<small>then ${rupees(p.monthly_paise)} / month</small>` : ""}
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
  const rich = (await db.rpc("admin_shops")).data;
  const extras = await adminExtras(shops, settings);
  show(html`<div class="row"><h1>Buildora Admin</h1><button data-click="logout">Log out</button></div>
    ${plans.map((p) => html`<form data-do="plan" data-view="plans" class="card"><input type="hidden" name="id" value="${p.id}">
      <label>Name<input name="name" value="${p.name}" required></label>
      <label>₹ per month<input name="monthly" type="number" min="1" step="0.01" value="${p.monthly_paise / 100}" required></label>
      <label>₹ per year<input name="yearly" type="number" min="1" step="0.01" value="${p.yearly_paise / 100}" required></label>
      <label>Product limit (empty = unlimited)<input name="limit" type="number" min="1" value="${p.product_limit}"></label>
      <label>Features<input name="features" value="${p.features}"></label>
      ${p.intro_paise === undefined ? "" : html`<input type="hidden" name="v10" value="1">
        <label>First-month offer price in ₹ (empty = no offer)<input name="intro" type="number" min="1" step="0.01" value="${p.intro_paise ? p.intro_paise / 100 : ""}"></label>
        <label><input type="checkbox" name="domain" style="width:auto" ${p.custom_domain ? "checked" : ""}> Allow the shop's own domain on this plan</label>`}
      <button>Save plan</button></form>`)}
    <form data-do="settings" data-view="plans" class="card">
      <label>Free trial days<input name="trial" type="number" min="0" max="365" value="${settings.trial_days}" required></label>
      <label>Grace days after expiry<input name="grace" type="number" min="0" max="90" value="${settings.grace_days}" required></label>
      <button>Save</button></form>
    <div data-view="shops" class="card c-violet"><h2>🏪 Shops (${shops.length})</h2>
      ${Array.isArray(rich) ? rich.map((r) => shopCard(r, subs.find((x) => x.shop_id === r.id), plans, shops)) : html`<p class="error">Run upgrade10.sql to see owner emails and links.</p>${subs.map((s) => subForm(s, plans, shops))}`}</div>
    ${settings.disabled_templates ? html`<form data-do="templates" data-view="templates" class="card"><h2>Templates</h2>${Object.keys(TEMPLATES).map((t) =>
      html`<label><input type="checkbox" name="on" value="${t}" style="width:auto" ${settings.disabled_templates.includes(t) ? "" : "checked"}> ${t}</label><br>`)}
      <button>Save templates</button></form>` : ""}
    <div data-view="plans" class="card"><h2>Payments</h2>${payments.map((p) => html`<p>${day(p.created_at)} · ${name(p.shop_id)} · ${rupees(p.amount_paise)} · ${p.status}</p>`)}</div>
    ${extras}`);
  appTabs("admin");
}
const subForm = (s, plans, shops) => html`<form data-do="sub" class="card">
      <input type="hidden" name="id" value="${s.shop_id}"><b>${shops.find((x) => x.id === s.shop_id)?.name}</b>
      <select name="plan">${plans.map((p) => html`<option value="${p.id}" ${p.id === s.plan_id ? "selected" : ""}>${p.name}</option>`)}</select>
      <input name="ends" type="date" value="${s.ends_at.slice(0, 10)}" required><button>Save</button>
      ${suspendButton(shops.find((x) => x.id === s.shop_id))}</form>`;
function shopCard(r, sub, plans, shops) {
  const link = adminSite(r.slug), state = r.suspended ? ["cancelled", "Suspended"] : r.published ? ["delivered", "Live"] : ["packed", "Draft"];
  const dom = r.custom_domain ? html`<div class="domrow">🌐 <b>${r.custom_domain}</b> <span class="stchip st-${DOMAIN_CHIP[r.domain_status]?.[0]}">${DOMAIN_CHIP[r.domain_status]?.[1]}</span>
      <button type="button" data-click="domainSet" data-id="${r.id}" data-status="active">Activate</button>
      <button type="button" data-click="domainSet" data-id="${r.id}" data-status="rejected">Reject</button></div>` : "";
  return html`<div class="card shopcard"><div class="row"><b>${r.name}</b><span class="stchip st-${state[0]}">${state[1]}</span></div>
    <div>🔗 ${link ? html`<a href="${link}" target="_blank">${link}</a>` : html`<b>${r.slug}</b> <small>(add MAIN_SITE_URL in config.js to get a link)</small>`}</div>
    <div>✉️ <a href="mailto:${r.email}">${r.email}</a>${r.whatsapp ? html` · 💬 <a href="https://wa.me/91${r.whatsapp}" target="_blank">${r.whatsapp}</a>` : ""}</div>
    <small>Joined ${day(r.created_at)} · 📦 ${r.products} products · 🧾 ${r.orders} orders</small>${dom}
    ${sub ? subForm(sub, plans, shops) : ""}</div>`;
}
clicks.domainSet = async ({ id, status }) => { check(await db.rpc("admin_domain", { p_shop: id, p_status: status })); await adminView(); };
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
submits.plan = (f) => adminSave(db.from("plans").update({ name: f.get("name"), monthly_paise: Math.round(f.get("monthly") * 100), yearly_paise: Math.round(f.get("yearly") * 100), product_limit: f.get("limit") ? Number(f.get("limit")) : null, features: f.get("features"),
  ...(f.has("v10") ? { intro_paise: f.get("intro") ? Math.round(f.get("intro") * 100) : null, custom_domain: f.has("domain") } : {}) }).eq("id", f.get("id")));
submits.settings = (f) => adminSave(db.from("settings").update({ trial_days: Number(f.get("trial")), grace_days: Number(f.get("grace")) }).eq("id", true));
submits.sub = (f) => adminSave(db.from("subscriptions").update({ plan_id: f.get("plan"), ends_at: f.get("ends") + "T23:59:59+05:30" }).eq("shop_id", f.get("id")));

/* ---------- Start ---------- */
addEventListener("DOMContentLoaded", async () => {
  if (new URLSearchParams(location.search).has("preview") && parent !== window) return startPreview();
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo && typeof DEMO_DATA !== "undefined" && Object.hasOwn(DEMO_DATA, demo) && !ADMIN) { appTabs("store"); return startDemo(demo); }
  if (slug === null) return show(html`<div class="card"><h1>Shop not found</h1></div>`);
  if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) return show(html`<div class="card"><h1>Setup needed</h1><p>Add your Supabase URL and anon key in config.js.</p></div>`);
  if (!window.supabase) return show(html`<div class="card">Could not load. Check your internet and refresh.</div>`);
  if (typeof renderStore !== "function" || typeof appTabs !== "function" || typeof loadTemplates !== "function")
    return show(html`<div class="card error">A website file is missing. Upload design.js, pwa.js, extras.js and the new HTML file.</div>`);
  const recovering = location.hash.includes("type=recovery");
  if (slug === "" && !ADMIN && !onOwnDomain && asked === null && !/(^localhost$|^127\.|\.vercel\.app$|\.localhost$)/.test(location.hostname)) {
    // A shop's own domain (e.g. www.myshop.com): find which shop it belongs to.
    const probe = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data } = await probe.rpc("shop_by_domain", { p_host: location.hostname });
    if (typeof data === "string") slug = data;
  }
  db = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, slug ? { auth: { persistSession: true, storageKey: "buildora-customer" } } : {});
  try {
    if (recovering) { await db.auth.getSession(); return resetView(); }
    await (slug ? loadStore() : dashboard());
  }
  catch (err) { show(html`<div class="card error">${err.message}</div>`); }
});
