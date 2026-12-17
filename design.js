"use strict";
// Templates, the website renderer and the drag-and-drop editor.
const FONTS = ["Poppins", "Playfair Display", "Nunito", "Space Grotesk", "Oswald", "Cormorant Garamond", "Manjari", "Baloo Chettan 2"];
const tpl = (primary, accent, bg, font, buttons, hero, card, icon, tagline) => ({ primary, accent, bg, font, buttons, hero, card, icon, tagline });
const TEMPLATES = {
  fashion: tpl("#be185d", "#f59e0b", "#fff7fb", "Playfair Display", "square", "center", "flat", "👗", "New styles every week"),
  grocery: tpl("#15803d", "#84cc16", "#f7fee7", "Nunito", "pill", "left", "shadow", "🥦", "Fresh to your door"),
  bakery: tpl("#b45309", "#fb7185", "#fffbeb", "Baloo Chettan 2", "pill", "center", "soft", "🧁", "Baked fresh today"),
  electronics: tpl("#1d4ed8", "#06b6d4", "#f0f7ff", "Space Grotesk", "round", "split", "outline", "🎧", "Smart gadgets, fair prices"),
  mobile: tpl("#6d28d9", "#ec4899", "#faf5ff", "Poppins", "round", "split", "shadow", "📱", "Phones and accessories"),
  footwear: tpl("#111827", "#f97316", "#fafaf9", "Oswald", "square", "left", "outline", "👟", "Step out in style"),
  cosmetics: tpl("#a21caf", "#fda4af", "#fdf4ff", "Cormorant Garamond", "pill", "center", "soft", "💄", "Glow your way"),
  furniture: tpl("#713f12", "#a3a380", "#faf7f2", "Poppins", "round", "left", "flat", "🛋️", "Made for your home"),
  general: tpl("#7c3aed", "#f59e0b", "#faf7ff", "Poppins", "round", "center", "soft", "🛍️", "Welcome to our shop"),
};
const BUILT_IN = Object.keys(TEMPLATES);
const CHOICES = { buttons: ["round", "pill", "square"], hero: ["center", "left", "split"], card: ["soft", "outline", "shadow", "flat"], columns: ["2", "3", "4"] };
const LABELS = { banner: "Banner", about: "About us", offer: "Offer strip", products: "Products", contact: "Contact" };

// Design data is owner input shown to visitors, so every value is checked before use.
function cleanDesign(raw, shop) {
  const d = raw && typeof raw === "object" ? raw : {};
  const name = Object.hasOwn(TEMPLATES, d.template) ? d.template : Object.hasOwn(TEMPLATES, shop.category) ? shop.category : "general";
  const base = TEMPLATES[name];
  const color = (v, f) => (/^#[0-9a-f]{6}$/i.test(v) ? v : f);
  const pick = (v, list, f) => (list.includes(v) ? v : f);
  const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  const image = (v) => (typeof v === "string" && /^https:\/\/[^\s"'()\\]+$/.test(v) ? v : "");
  const seen = new Set();
  const sections = (Array.isArray(d.sections) ? d.sections : [])
    .filter((s) => s && Object.hasOwn(LABELS, s.type) && !seen.has(s.type) && seen.add(s.type));
  for (const type of Object.keys(LABELS)) if (!seen.has(type)) sections.push({ type, visible: type === "banner" || type === "products" });
  const defaults = { banner: [shop.name, base.tagline], about: ["About us", ""], offer: ["Today's offer", ""], products: ["Our products", ""], contact: ["Contact us", ""] };
  return {
    template: name,
    primary: color(d.primary, base === TEMPLATES.general ? shop.theme_color || base.primary : base.primary),
    accent: color(d.accent, base.accent), bg: color(d.bg, base.bg),
    font: pick(d.font, FONTS, base.font), buttons: pick(d.buttons, CHOICES.buttons, base.buttons),
    hero: pick(d.hero, CHOICES.hero, base.hero), card: pick(d.card, CHOICES.card, base.card),
    columns: pick(d.columns, CHOICES.columns, "3"), menu: d.menu !== false, animate: d.animate !== false,
    sections: sections.map((s) => ({
      type: s.type, visible: s.type === "products" || !!s.visible,
      title: str(s.title ?? defaults[s.type][0], 80), text: str(s.text ?? defaults[s.type][1], 600), image: image(s.image),
    })),
  };
}

function useFont(font) {
  if (document.querySelector(`link[data-font="${font}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.dataset.font = font;
  link.href = `https://fonts.googleapis.com/css2?family=${font.replace(/ /g, "+")}:wght@400;700&display=swap`;
  document.head.append(link);
}

function renderStore() {
  const { shop } = store;
  const d = cleanDesign(shop.design, shop);
  useFont(d.font);
  const root = document.documentElement.style;
  root.setProperty("--brand", d.primary); root.setProperty("--accent", d.accent); root.setProperty("--bg", d.bg);
  root.setProperty("--font", `"${d.font}"`);
  document.body.className = `site btn-${d.buttons} hero-${d.hero} card-${d.card} cols-${d.columns}${d.animate ? " animate" : ""}`;
  const visible = d.sections.filter((s) => s.visible);
  const block = (s) => {
    if (s.type === "banner") return html`<section id="s-banner" data-view="home" class="hero">
      <div><span class="icon">${TEMPLATES[d.template].icon}</span><h1>${s.title}</h1><p>${s.text}</p></div>
      ${s.image ? html`<img src="${s.image}" alt="">` : ""}</section>`;
    if (s.type === "products") return html`<section id="s-products" data-view="home products"><h2>${s.title}</h2><div id="list"></div></section>`;
    return html`<section id="s-${s.type}" data-view="${s.type === "offer" ? "home" : "home contact"}" class="${s.type === "offer" ? "offer" : "card"}"><h2>${s.title}</h2>
      <p style="white-space:pre-line">${s.text}</p>${s.image ? html`<img class="wide" src="${s.image}" alt="">` : ""}</section>`;
  };
  show(html`${d.menu ? html`<nav><b>${shop.name}</b>${visible.filter((s) => s.type !== "banner").map((s) =>
      html`<button data-click="goto" data-id="${s.type}">${s.title || LABELS[s.type]}</button>`)}</nav>` : ""}
    ${visible.map(block)}
    <div data-view="contact" class="card">${shop.whatsapp ? html`<a class="btn wa" href="https://wa.me/91${shop.whatsapp}" target="_blank">Chat on WhatsApp</a>
      <a class="btn" href="tel:+91${shop.whatsapp}">Call ${shop.whatsapp}</a>` : html`<p>Contact details coming soon.</p>`}
      <p><a href="${onOwnDomain ? `${location.protocol}//${C.ROOT_DOMAIN}` : location.pathname}">Shop owner login</a></p></div>
    <p data-view="cart" id="empty">Your cart is empty. Add products first.</p>
    <form data-do="order" data-view="cart" id="checkout" class="card hidden">
      <h2 id="total"></h2>
      <input name="name" placeholder="Your name" minlength="2" maxlength="80" required>
      <input name="phone" placeholder="10-digit mobile number" inputmode="tel" required>
      <textarea name="address" placeholder="House name, street, place, PIN code" minlength="8" maxlength="400" required></textarea>
      <button>${shop.whatsapp ? "Order on WhatsApp" : "Place order (pay on delivery)"}</button>
    </form>
    <div data-view="cart" id="notice"></div>`);
  appTabs("store");
  appManifest(shop.name, d.primary, slug);
  drawCart();
}
clicks.goto = ({ id }) => { clicks.tab({ id: "home" }); document.getElementById("s-" + id)?.scrollIntoView({ behavior: "smooth" }); };

/* ---------- Preview frame ---------- */
function startPreview() {
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== parent || !e.data?.shop) return;
    const y = scrollY;
    store = e.data;
    renderStore();
    scrollTo(0, y);
  });
  submits.order = () => alert("This is a preview. Orders work on the published website.");
  parent.postMessage("preview-ready", location.origin);
}

/* ---------- Editor ---------- */
let edit;
const WIDTHS = { mobile: 390, tablet: 768, desktop: 1200 };

clicks.editor = async () => {
  const shop = check(await db.from("shops").select("*").eq("id", shopId).maybeSingle());
  if (!shop.design) return alert("Run upgrade2.sql in Supabase first.");
  const categories = check(await db.from("categories").select("id,name").eq("shop_id", shopId).order("name"));
  const products = check(await db.from("products").select("id,name,price_paise,image_url,category_id").eq("shop_id", shopId).eq("active", true));
  await loadTemplates();
  edit = { shop, categories, products, design: cleanDesign(shop.design, shop), device: "mobile", dirty: false };
  const settings = (await db.from("settings").select("*").maybeSingle()).data;
  edit.disabled = settings?.disabled_templates || [];
  drawEditor();
};

function drawEditor() {
  const d = edit.design;
  const select = (key, label, list) => html`<label>${label}<select data-edit="${key}">${list.map((v) => html`<option ${d[key] === v ? "selected" : ""}>${v}</option>`)}</select></label>`;
  const color = (key, label) => html`<label>${label}<input type="color" data-edit="${key}" value="${d[key]}"></label>`;
  const toggle = (key, label) => html`<label><input type="checkbox" data-edit="${key}" style="width:auto" ${d[key] ? "checked" : ""}> ${label}</label><br>`;
  appTabs(null);
  document.body.className = "editing";
  show(html`<div class="row"><button data-click="closeEditor">Back</button><button data-click="publish">Publish design</button></div>
    <div class="editor"><div>
      <div class="card"><h2>Template</h2><div class="row">${Object.keys(TEMPLATES).filter((t) => !edit.disabled.includes(t)).map((t) =>
        html`<button data-click="template" data-id="${t}" style="background:${TEMPLATES[t].primary};opacity:${d.template === t ? 1 : 0.65}">${TEMPLATES[t].icon} ${t}</button>`)}</div></div>
      <div class="card"><h2>Style</h2>${color("primary", "Main colour")}${color("accent", "Second colour")}${color("bg", "Background")}
        ${select("font", "Font", FONTS)}${select("buttons", "Buttons", CHOICES.buttons)}${select("hero", "Banner layout", CHOICES.hero)}
        ${select("card", "Card style", CHOICES.card)}${select("columns", "Products per row (desktop)", CHOICES.columns)}
        ${toggle("menu", "Show menu")}${toggle("animate", "Animations")}</div>
      <div class="card"><h2>Page sections</h2><small>Drag ☰ or use the arrows.</small>
        ${d.sections.map((s, i) => html`<div class="section" data-i="${i}">
          <div class="row"><span class="handle">☰</span><b style="flex:1">${LABELS[s.type]}</b>
            <button data-click="move" data-i="${i}" data-by="-1">↑</button><button data-click="move" data-i="${i}" data-by="1">↓</button></div>
          ${s.type === "products" ? "" : html`<label><input type="checkbox" data-sec="${i}" data-key="visible" style="width:auto" ${s.visible ? "checked" : ""}> Show</label>`}
          <input data-sec="${i}" data-key="title" value="${s.title}" placeholder="Heading" maxlength="80">
          ${s.type === "products" ? "" : html`<textarea data-sec="${i}" data-key="text" maxlength="600" placeholder="Text">${s.text}</textarea>
            <label>Photo<input type="file" accept="image/*" data-sec="${i}"></label>
            ${s.image ? html`<button data-click="noImage" data-i="${i}">Remove photo</button>` : ""}`}
        </div>`)}</div>
    </div>
    <div class="preview"><div class="row">${Object.keys(WIDTHS).map((w) => html`<button data-click="device" data-id="${w}">${w}</button>`)}</div>
      <div id="frame"><iframe id="preview" title="Preview" src="${location.pathname}?preview=1"></iframe></div></div></div>`);
  sizePreview();
}

// The frame has the real device width and is scaled down to fit, so media queries behave correctly.
function sizePreview() {
  const box = document.getElementById("frame"), frame = document.getElementById("preview");
  if (!box) return;
  const width = WIDTHS[edit.device], scale = Math.min(1, box.clientWidth / width);
  Object.assign(frame.style, { width: width + "px", height: 620 / scale + "px", transform: `scale(${scale})` });
}
function sendPreview() {
  document.getElementById("preview")?.contentWindow.postMessage(
    { shop: { ...edit.shop, design: edit.design }, categories: edit.categories, products: edit.products }, location.origin);
}
const changed = (redraw) => {
  edit.dirty = true;
  if (redraw) { const y = scrollY; drawEditor(); scrollTo(0, y); } else sendPreview();
};
addEventListener("resize", sizePreview);
addEventListener("message", (e) => { if (e.origin === location.origin && e.data === "preview-ready") sendPreview(); });
addEventListener("beforeunload", (e) => { if (edit?.dirty) e.preventDefault(); });

document.addEventListener("input", (e) => {
  const t = e.target;
  if (!edit || t.type === "file") return;
  const value = t.type === "checkbox" ? t.checked : t.value;
  if (t.dataset.edit) { edit.design[t.dataset.edit] = value; changed(false); }
  else if (t.dataset.sec) { edit.design.sections[t.dataset.sec][t.dataset.key] = value; changed(false); }
});

// Phone photos are large, so shrink them before upload.
async function uploadPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
  const { data: { session } } = await db.auth.getSession();
  const path = `${session.user.id}/${crypto.randomUUID()}.jpg`;
  const { error } = await db.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw new Error("Photo upload failed: " + error.message);
  return db.storage.from("photos").getPublicUrl(path).data.publicUrl;
}
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (!edit || t.type !== "file" || !t.dataset.sec || !t.files[0]) return;
  try { edit.design.sections[t.dataset.sec].image = await uploadPhoto(t.files[0]); changed(true); }
  catch (err) { alert(err.message); }
});

const moveSection = (from, to) => {
  const list = edit.design.sections;
  if (to < 0 || to >= list.length || from === to) return false;
  list.splice(to, 0, list.splice(from, 1)[0]);
  return true;
};
let dragging = null;
document.addEventListener("pointerdown", (e) => {
  const handle = e.target.closest(".handle");
  if (handle) { dragging = handle.closest(".section"); dragging.classList.add("dragging"); e.preventDefault(); }
});
// Scroll the page when dragging near the top or bottom of a phone screen.
document.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  if (e.clientY < 80) scrollBy(0, -20);
  else if (e.clientY > innerHeight - 80) scrollBy(0, 20);
});
document.addEventListener("pointerup", (e) => {
  if (!dragging) return;
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(".section");
  const from = Number(dragging.dataset.i);
  dragging.classList.remove("dragging");
  dragging = null;
  if (target && moveSection(from, Number(target.dataset.i))) changed(true);
});
document.addEventListener("pointercancel", () => { dragging?.classList.remove("dragging"); dragging = null; });

clicks.move = ({ i, by }) => { if (moveSection(Number(i), Number(i) + Number(by))) changed(true); };
clicks.noImage = ({ i }) => { edit.design.sections[i].image = ""; changed(true); };
clicks.device = ({ id }) => { edit.device = id; sizePreview(); };
clicks.template = ({ id }) => {
  const { sections, menu, animate, columns } = edit.design;
  const next = cleanDesign({ template: id, sections, menu, animate, columns }, edit.shop);
  next.primary = TEMPLATES[id].primary;
  edit.design = next;
  changed(true);
};
clicks.publish = async () => {
  const { error } = await db.from("shops").update({ design: cleanDesign(edit.design, edit.shop), theme_color: edit.design.primary }).eq("id", edit.shop.id);
  if (error) return alert(error.message);
  edit.dirty = false;
  alert(edit.shop.published ? "Design published." : "Design saved. Tick Published on the dashboard to put the shop online.");
};
clicks.closeEditor = async () => {
  if (edit.dirty && !confirm("Leave without publishing your changes?")) return;
  edit = null; document.body.className = "";
  await dashboard();
};
