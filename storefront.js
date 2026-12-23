"use strict";
// App-style shop website: header, slider, categories, products, search, cart, account.
let D, catView = null, picks = {}, slideTimer = 0, drawerOpen = false;
let me = null, authMode = "login", orderTimer = 0;   // customer account on this shop

const pct = (p) => (p.mrp_paise > p.price_paise ? Math.round(100 - (p.price_paise * 100) / p.mrp_paise) : 0);
const colorOk = (c) => CSS.supports("color", c);
const sIcon = () => (TEMPLATES[D.template] || TEMPLATES.general).icon;
const sBanner = () => D.sections.find((s) => s.type === "banner");
const sSection = (type) => D.sections.find((s) => s.type === type);
const nameOf = (v) => String(v).toLowerCase();
function toast(msg) {
  const t = Object.assign(document.createElement("div"), { className: "toast", textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}
async function refreshMe() {
  if (!db) return;
  const { data } = await db.auth.getSession();
  me = data?.session?.user || null;
}
const meta = () => me?.user_metadata || {};
const myName = () => meta().name || (me?.email || "").split("@")[0] || "there";
const dateOf = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const TRACK = [["new", "Placed", "🧾"], ["confirmed", "Confirmed", "✅"], ["packed", "Packed", "📦"], ["shipped", "On the way", "🚚"], ["delivered", "Delivered", "🎉"]];
const stLabel = (s) => (s === "cancelled" ? "Cancelled" : (TRACK.find((t) => t[0] === s) || [0, s])[1]);
function orderCard(o) {
  const at = TRACK.findIndex((t) => t[0] === o.status), gone = o.status === "cancelled";
  return html`<div class="card ocard ${gone ? "gone" : ""}"><div class="row"><b>Order #${o.id.slice(0, 8)}</b><span class="stchip st-${o.status}">${stLabel(o.status)}</span></div>
    <small>${dateOf(o.created_at)} · <b>${rupees(o.total_paise)}</b></small>
    ${gone ? html`<p class="error">This order was cancelled.</p>`
      : html`<ol class="track">${TRACK.map(([, label, icon], i) => html`<li class="${i < at ? "done" : i === at ? "now" : ""}"><span>${i <= at ? icon : ""}</span><small>${label}</small></li>`)}</ol>`}
    <div class="oitems">${o.order_items.map((i) => html`<div>${i.product_name}${i.variant ? html` <small>(${i.variant})</small>` : ""} × ${i.qty}</div>`)}</div>
    ${o.status_at ? html`<small>Last update: ${dateOf(o.status_at)}</small>` : ""}
    <div class="row">${o.status === "new" ? html`<button type="button" class="danger" data-click="cancelOrder" data-id="${o.id}">Cancel order</button>` : ""}
      ${store.shop.whatsapp ? html`<a class="btn wa" target="_blank" href="${`https://wa.me/91${store.shop.whatsapp}?text=${encodeURIComponent(`Hi, about my order #${o.id.slice(0, 8)}`)}`}">💬 Ask the shop</a>` : ""}</div></div>`;
}
async function loadMyOrders() {
  if (!me || !db || !document.getElementById("myorders")) return;
  const { data, error } = await db.from("orders")
    .select("id,status,status_at,total_paise,created_at,order_items(product_name,variant,qty,price_paise)")
    .eq("shop_id", store.shop.id).eq("customer_id", me.id).order("created_at", { ascending: false }).limit(30);
  const box = document.getElementById("myorders");
  if (!box) return; // customer left this page while loading
  box.innerHTML = error ? html`<p class="error">${/customer_id|status_at/.test(error.message) ? "Order tracking is not set up yet. The shop owner must run upgrade9.sql." : error.message}</p>`
    : data.length ? html`${data.map(orderCard)}` : html`<p class="empty">No orders yet. Your orders will appear here with live status.</p>`;
}
const acctCard = () => {
  if (!db) return html`<div class="card acct"><h2>👤 Customer account</h2><p>This is a demo shop. On a real shop, customers log in to track their orders.</p></div>`;
  if (me) return html`<div class="card acct hi"><span class="avatar">${myName()[0].toUpperCase()}</span><div style="flex:1;min-width:0"><b>Hi, ${myName()} 👋</b><small>${me.email}</small></div>
      <button type="button" class="glass" data-click="custLogout">Log out</button></div>
    <h2 class="center">🧾 My orders</h2><div id="myorders"><p class="empty">Loading your orders…</p></div>`;
  const up = authMode === "signup";
  return html`<div class="card acct auth"><h2>${up ? "Create your account" : "Welcome back!"}</h2><p>Log in to track your orders and check out faster.</p>
    <div class="seg"><button type="button" class="${up ? "" : "on"}" data-click="authmode" data-v="login">Log in</button><button type="button" class="${up ? "on" : ""}" data-click="authmode" data-v="signup">Sign up</button></div>
    <form data-do="custAuth"><input type="hidden" name="mode" value="${authMode}">
      ${up ? html`<input name="name" placeholder="Your name" minlength="2" maxlength="80" required><input name="phone" placeholder="10-digit mobile number" inputmode="tel" required>` : ""}
      <input name="email" type="email" placeholder="Email" autocomplete="email" required>
      <input name="password" type="password" placeholder="Password (8+ characters)" minlength="8" autocomplete="${up ? "new-password" : "current-password"}" required>
      <button>${up ? "Create account" : "Log in"}</button></form>
    ${up ? "" : html`<button type="button" class="link" data-click="forgot">Forgot password?</button>`}</div>`;
};
submits.custAuth = async (f) => {
  const creds = { email: f.get("email").trim(), password: f.get("password") };
  if (f.get("mode") === "signup") {
    const name = f.get("name").trim(), phone = f.get("phone").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (name.length < 2) throw new Error("Please enter your name.");
    if (!/^[6-9]\d{9}$/.test(phone)) throw new Error("Please enter a 10-digit mobile number.");
    const data = check(await db.auth.signUp({ ...creds, options: { data: { name, phone }, emailRedirectTo: location.origin + location.pathname + location.search } }));
    if (!data.session) { authMode = "login"; drawStage(); return alert("Almost done! Check your email and tap the confirm link, then log in."); }
  } else check(await db.auth.signInWithPassword(creds));
  await refreshMe();
  drawStage();
  toast("Welcome, " + myName() + "!");
};
clicks.authmode = ({ v }) => { authMode = v === "signup" ? "signup" : "login"; drawStage(); };
clicks.custLogout = async () => {
  try { await db.auth.signOut({ scope: "local" }); } finally { me = null; drawStage(); scrollTo(0, 0); }
};
clicks.cancelOrder = async ({ id }) => {
  if (!confirm("Cancel this order?")) return;
  check(await db.rpc("cancel_my_order", { p_order: id }));
  toast("Order cancelled");
  await loadMyOrders();
};
const redraw = () => { const y = scrollY; drawStage(); scrollTo(0, y); };

const photo = (p) => (p.image_url ? html`<img src="${p.image_url}" alt="${p.name}" loading="lazy">` : html`<div class="noimg">${sIcon()}</div>`);
function card(p) {
  const pk = picks[p.id] || {}, off = pct(p);
  return html`<div class="pcard"><div class="pimg">${photo(p)}</div><b class="pname">${p.name}</b>
    <div class="pprice"><strong>${rupees(p.price_paise)}</strong>${off ? html` <s>${rupees(p.mrp_paise)}</s> <span class="off">${off}% OFF</span>` : ""}</div>
    ${p.sizes.length ? html`<div class="chips">${p.sizes.map((s) => html`<button type="button" data-click="pick" data-id="${p.id}" data-kind="size" data-v="${s}" class="${pk.size === s ? "on" : ""}">${s}</button>`)}</div>` : ""}
    ${p.colors.length ? html`<div class="chips">${p.colors.map((c) => colorOk(c)
      ? html`<button type="button" data-click="pick" data-id="${p.id}" data-kind="color" data-v="${c}" class="dot ${pk.color === c ? "on" : ""}" style="background:${c}" title="${c}" aria-label="${c}"></button>`
      : html`<button type="button" data-click="pick" data-id="${p.id}" data-kind="color" data-v="${c}" class="${pk.color === c ? "on" : ""}">${c}</button>`)}</div>` : ""}
    <button type="button" class="addbtn" data-click="add" data-id="${p.id}">🛒 Add to Cart</button></div>`;
}
const grid = (list) => (list.length ? html`<div class="pgrid">${list.map(card)}</div>` : html`<p class="empty">No products found.</p>`);
const countIn = (c) => store.products.filter((p) => p.category_id === c.id).length;
const thumb = (c) => (c.image_url ? html`<img src="${c.image_url}" alt="${c.name}" loading="lazy">` : html`<span class="cemoji">${sIcon()}</span>`);

const views = {
  home() {
    const b = sBanner(), imgs = b?.visible ? b.images : [];
    const hero = !b?.visible ? "" : imgs.length
      ? html`<section id="s-banner" class="slider"><div id="slides">${imgs.map((u) => html`<img src="${u}" alt="${b.title}">`)}</div>
          ${imgs.length > 1 ? html`<button class="arrow l" data-click="slide" data-by="-1" aria-label="Previous">‹</button><button class="arrow r" data-click="slide" data-by="1" aria-label="Next">›</button>
          <div class="dotsbar">${imgs.map((_, i) => html`<i class="${i ? "" : "on"}"></i>`)}</div>` : ""}</section>`
      : html`<section id="s-banner" class="hero"><div><h1>${b.title}</h1><p>${b.text}</p></div></section>`;
    const about = sSection("about");
    return html`${hero}
      ${store.categories.length ? html`<h2 class="center">Shop by Category</h2><div class="catrow">${store.categories.map((c) =>
        html`<button class="cat" data-click="opencat" data-id="${c.id}"><span class="circle">${thumb(c)}</span>${c.name}</button>`)}</div>` : ""}
      <div class="cta"><button class="explore" data-click="explore">✦ Explore Our Collection ✦</button><small>DISCOVER YOUR NEXT FAVORITE LOOK</small></div>
      <div class="row"><h2 id="s-products" style="margin:0">${sSection("products")?.title || "Our products"}</h2><button class="link" data-click="viewall">View All →</button></div>
      ${grid(store.products.slice(0, 8))}
      ${about?.visible ? html`<section id="s-about" class="card"><h2>${about.title}</h2><p style="white-space:pre-line">${about.text}</p></section>` : ""}`;
  },
  categories() {
    if (catView !== null) {
      const c = store.categories.find((x) => x.id === catView);
      const list = catView === "all" ? store.products : store.products.filter((p) => p.category_id === catView);
      return html`<button class="link" data-click="catback">← All categories</button><h2>${c ? c.name : "All products"}</h2>${grid(list)}`;
    }
    return html`<div class="card head"><h2>All Categories</h2><p>${store.categories.length} categories · ${store.products.length} products</p>
      <input id="catq" type="search" placeholder="🔍 Find a category"></div>
      <div class="pgrid"><button class="ccard" data-click="viewall" data-name="all products"><span class="circle big"><span class="cemoji">${sIcon()}</span></span><b>All products</b><small>${store.products.length} products</small></button>
      ${store.categories.map((c) => html`<button class="ccard" data-click="opencat" data-id="${c.id}" data-name="${nameOf(c.name)}"><span class="circle big">${thumb(c)}</span><b>${c.name}</b><small>${countIn(c)} products</small></button>`)}</div>`;
  },
  search: () => html`<input id="q" type="search" class="bigsearch" placeholder="🔍 Search products" value="${query}" autocomplete="off"><div id="results"></div>`,
  cart: () => html`<div id="lines"></div>
    <form data-do="order" id="checkout" class="card hidden"><h2 id="total"></h2>
      ${!db ? "" : me ? html`<p class="trackok">✅ Logged in as <b>${myName()}</b>. You can track this order in Account.</p>`
        : html`<div class="trackpromo"><b>🔐 Log in to track your order</b><small>Follow it live: Placed → Packed → On the way → Delivered.</small><button type="button" data-click="tab" data-id="account">Log in / Sign up</button></div>`}
      <input name="name" placeholder="Your name" minlength="2" maxlength="80" value="${meta().name || ""}" required>
      <input name="phone" placeholder="10-digit mobile number" inputmode="tel" value="${meta().phone || ""}" required>
      <textarea name="address" placeholder="House name, street, place, PIN code" minlength="8" maxlength="400" required>${meta().address || ""}</textarea>
      <button>${store.shop.whatsapp ? "Order on WhatsApp" : "Place order (pay on delivery)"}</button></form><div id="notice"></div>`,
  account() {
    const sh = store.shop, about = sSection("about"), contact = sSection("contact");
    return html`${acctCard()}
      <div class="card"><h2>${sh.name}</h2><p>${sIcon()} ${TEMPLATES[D.template]?.tagline || ""}</p></div>
      ${about?.visible ? html`<div class="card"><h2>${about.title}</h2><p style="white-space:pre-line">${about.text}</p></div>` : ""}
      <div class="card"><h2>${contact?.title || "Contact us"}</h2>${contact?.visible && contact.text ? html`<p style="white-space:pre-line">${contact.text}</p>` : ""}
        ${sh.whatsapp ? html`<a class="btn wa" href="https://wa.me/91${sh.whatsapp}" target="_blank">Chat on WhatsApp</a> <a class="btn" href="tel:+91${sh.whatsapp}">Call ${sh.whatsapp}</a>` : html`<p>Contact details coming soon.</p>`}</div>
      <div class="card"><button data-click="install">📲 Install this shop on your phone</button></div>`;
  },
};
let query = "";

function drawStage() {
  clearInterval(slideTimer); clearInterval(orderTimer);
  const tab = document.body.dataset.tab || "home", stage = document.getElementById("stage");
  if (!stage || !views[tab]) return;
  stage.innerHTML = views[tab]();
  if (tab === "home") startSlider();
  if (tab === "cart") drawLines();
  if (tab === "account" && me && db) { loadMyOrders(); orderTimer = setInterval(loadMyOrders, 30000); }
  if (tab === "search") { drawResults(); document.getElementById("q")?.focus(); }
}

function startSlider() {
  const box = document.getElementById("slides"), n = box?.children.length;
  if (!box || n < 2) return;
  const at = () => Math.round(box.scrollLeft / box.clientWidth);
  box.onscroll = () => document.querySelectorAll(".dotsbar i").forEach((d, i) => d.classList.toggle("on", i === at()));
  slideTimer = setInterval(() => box.scrollTo({ left: box.clientWidth * ((at() + 1) % n), behavior: "smooth" }), 4500);
}
clicks.slide = ({ by }) => {
  const box = document.getElementById("slides"), n = box.children.length;
  box.scrollTo({ left: box.clientWidth * ((Math.round(box.scrollLeft / box.clientWidth) + Number(by) + n) % n), behavior: "smooth" });
};

function renderStore() {
  const { shop } = store;
  D = cleanDesign(shop.design, shop);
  store.products.forEach((p) => { p.sizes ||= []; p.colors ||= []; });
  useFont(D.font);
  const root = document.documentElement.style;
  root.setProperty("--brand", D.primary); root.setProperty("--accent", D.accent); root.setProperty("--bg", D.bg);
  root.setProperty("--font", `"${D.font}"`);
  document.body.className = `site btn-${D.buttons} hero-${D.hero} card-${D.card} cols-${D.columns}${D.animate ? " animate" : ""}`;
  const offer = sSection("offer");
  show(html`${offer?.visible ? html`<div id="s-offer" class="announce">${offer.text || offer.title}</div>` : ""}
    <header class="shophead"><button data-click="menu" aria-label="Menu">☰</button><button data-click="tab" data-id="search" aria-label="Search">🔍</button>
      <b class="brand">${shop.name}</b>
      <button data-click="tab" data-id="account" aria-label="Account">👤</button><button data-click="tab" data-id="cart" aria-label="Cart">🛍<b class="cbadge"></b></button></header>
    <div id="drawer" class="drawer ${drawerOpen ? "" : "hidden"}">${TABS.store.map(([id, , label]) => html`<button data-click="tab" data-id="${id}">${label}</button>`)}
      ${shop.whatsapp ? html`<a class="btn wa" href="https://wa.me/91${shop.whatsapp}" target="_blank">WhatsApp</a>` : ""}</div>
    <div id="stage"></div>`);
  appTabs("store");
  appManifest(shop.name, D.primary, slug);
  drawStage();
}
clicks.menu = () => { drawerOpen = !drawerOpen; document.getElementById("drawer")?.classList.toggle("hidden", !drawerOpen); };

// Tab changes redraw the page; tapping the Categories tab always returns to the list.
const baseTab = clicks.tab;
const goTab = (id) => { drawerOpen = false; baseTab({ id }); if (tabMode === "store") { document.getElementById("drawer")?.classList.add("hidden"); drawStage(); } };
clicks.tab = ({ id }) => { if (id === "categories") catView = null; goTab(id); };
clicks.opencat = ({ id }) => { catView = id; goTab("categories"); };
clicks.viewall = () => { catView = "all"; goTab("categories"); };
clicks.catback = () => { catView = null; drawStage(); scrollTo(0, 0); };
clicks.explore = () => { document.getElementById("s-products")?.scrollIntoView({ behavior: "smooth" }); };
clicks.pick = ({ id, kind, v }) => { const pk = (picks[id] ||= {}); pk[kind] = pk[kind] === v ? "" : v; redraw(); };
clicks.add = ({ id }) => {
  const p = store.products.find((x) => x.id === id), pk = picks[id] || {};
  if (p.sizes.length && !pk.size) return toast("Please choose a size");
  if (p.colors.length && !pk.color) return toast("Please choose a colour");
  const key = [id, pk.size || "", pk.color || ""].join("|");
  cart[key] = { id, size: pk.size || "", color: pk.color || "", qty: Math.min(99, (cart[key]?.qty || 0) + 1) };
  notice = ""; cartBadge(); toast("Added to cart");
};

const lines = () => Object.entries(cart).map(([key, l]) => ({ key, ...l, p: store.products.find((x) => x.id === l.id) })).filter((l) => l.p);
const variantOf = (l) => [l.size && `Size ${l.size}`, l.color].filter(Boolean).join(", ");
function drawLines() {
  const box = document.getElementById("lines");
  if (!box) return;
  const list = lines(), total = list.reduce((s, l) => s + l.p.price_paise * l.qty, 0);
  box.innerHTML = list.length ? html`${list.map((l) => html`<div class="card line"><div class="lthumb">${photo(l.p)}</div><div style="flex:1"><b>${l.p.name}</b>
      <div>${variantOf(l)}</div><div>${rupees(l.p.price_paise)}</div></div>
      <div class="row"><button data-click="qty" data-key="${l.key}" data-by="-1">−</button><b>${l.qty}</b><button data-click="qty" data-key="${l.key}" data-by="1">+</button></div></div>`)}` :
    html`<p class="empty" id="empty">${notice ? "" : "Your cart is empty. Add products first."}</p>`;
  document.getElementById("checkout")?.classList.toggle("hidden", !list.length);
  const t = document.getElementById("total"); if (t) t.textContent = "Your order: " + rupees(total);
  const n = document.getElementById("notice"); if (n && notice && !n.innerHTML) n.textContent = notice;
  cartBadge();
}
clicks.qty = ({ key, by }) => {
  const l = cart[key]; if (!l) return;
  l.qty = Math.min(99, l.qty + Number(by));
  if (l.qty < 1) delete cart[key];
  notice = ""; drawLines();
};

function drawResults() {
  const box = document.getElementById("results"), q = nameOf(query).trim();
  if (!box) return;
  const hits = !q ? [] : store.products.filter((p) => nameOf(p.name).includes(q) || nameOf(store.categories.find((c) => c.id === p.category_id)?.name || "").includes(q));
  box.innerHTML = q ? grid(hits) : html`<p class="empty">Type to search ${store.products.length} products.</p>`;
}
document.addEventListener("input", (e) => {
  if (!store || !D) return;
  if (e.target.id === "q") { query = e.target.value; drawResults(); }
  if (e.target.id === "catq") {
    const q = nameOf(e.target.value).trim();
    document.querySelectorAll(".ccard").forEach((c) => c.classList.toggle("hidden", !!q && !c.dataset.name.includes(q)));
  }
});

submits.order = async (f, form) => {
  const details = { name: f.get("name").trim(), phone: f.get("phone").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, ""), address: f.get("address").trim() };
  if (details.name.length < 2) throw new Error("Please enter your name.");
  if (!/^[6-9]\d{9}$/.test(details.phone)) throw new Error("Please enter a 10-digit mobile number.");
  if (details.address.length < 8) throw new Error("Please enter the full address: house name, street, place.");
  const items = lines();
  if (!items.length) throw new Error("Your cart is empty.");
  const { data, error } = await db.rpc("place_order", {
    p_slug: slug, p_name: details.name, p_phone: details.phone, p_address: details.address,
    p_items: items.map((l) => ({ product_id: l.id, qty: l.qty, size: l.size || null, color: l.color || null })),
  });
  if (error) throw new Error(error.message.startsWith("Too many") || error.message.startsWith("Please choose") ? error.message : "Could not place the order: " + error.message);
  const ref = String(data).slice(0, 8);
  const sent = items.map((l) => ({ name: l.p.name, variant: variantOf(l), qty: l.qty, price_paise: l.p.price_paise }));
  cart = {}; form.reset(); notice = "Order placed. Reference: " + ref;
  drawLines();
  const track = me ? html`<button type="button" data-click="tab" data-id="account">📍 Track my order</button>` : "";
  if (me) { // remember details for next time
    me.user_metadata = { ...meta(), ...details };
    db.auth.updateUser({ data: details }).catch(() => {});
  }
  const box = document.getElementById("notice");
  if (store.shop.whatsapp) {
    const link = whatsappLink(store.shop, sent, details, ref);
    box.innerHTML = html`<div class="card ok"><h2>🎉 Order saved!</h2><p>Reference: ${ref}. Now send it to the shop on WhatsApp.</p>
      <a class="btn wa" href="${link}">Send order on WhatsApp</a> ${track}</div>`;
    location.href = link;
  } else box.innerHTML = html`<div class="card ok"><h2>🎉 Order placed!</h2><p>Reference: ${ref}. The shop will contact you soon.</p>${track}</div>`;
};
