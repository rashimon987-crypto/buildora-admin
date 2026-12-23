"use strict";
// App feel: bottom buttons, install on phone, WhatsApp order message.
const TABS = {
  store: [["home", "🏠", "Home"], ["categories", "▦", "Categories"], ["search", "🔍", "Search"], ["cart", "🛒", "Cart"], ["account", "👤", "Account"]],
  owner: [["shop", "🏪", "My shop"], ["products", "📦", "Products"], ["orders", "🧾", "Orders"], ["chat", "💬", "Chat"]],
  admin: [["shops", "🏪", "Shops"], ["plans", "💳", "Plans"], ["templates", "🎨", "Templates"], ["chat", "💬", "Chat"], ["settings", "⚙️", "Settings"]],
  guest: [],
};
let installEvent = null, tabMode = null;

function appTabs(mode) {
  tabMode = mode;
  let bar = document.getElementById("tabs");
  if (!bar) { bar = document.createElement("nav"); bar.id = "tabs"; document.body.append(bar); }
  if (!mode) { bar.innerHTML = ""; delete document.body.dataset.tab; return; }
  const tabs = TABS[mode];
  if (tabs.length && !tabs.some((t) => t[0] === document.body.dataset.tab)) document.body.dataset.tab = tabs[0][0];
  if (!tabs.length) delete document.body.dataset.tab;
  const installed = matchMedia("(display-mode: standalone)").matches;
  bar.innerHTML = html`${tabs.map(([id, icon, label]) => html`<button type="button" data-click="tab" data-id="${id}" class="${document.body.dataset.tab === id ? "on" : ""}">
      <span>${icon}</span>${label}${id === "cart" ? html`<b class="cbadge"></b>` : ""}</button>`)}
    ${installed || tabMode === "admin" || tabMode === "store" ? "" : html`<button type="button" data-click="install"><span>📲</span>Install</button>`}`;
  cartBadge();
}
function cartBadge() {
  const total = Object.values(cart).reduce((a, l) => a + l.qty, 0) || "";
  document.querySelectorAll(".cbadge").forEach((b) => (b.textContent = total));
}

// Gives the main site and every shop its own name and colour when installed.
function appManifest(name, color, shop) {
  let link = document.querySelector("link[rel=manifest]");
  if (!link) { link = document.createElement("link"); link.rel = "manifest"; document.head.append(link); }
  const q = new URLSearchParams({ name, color, ...(shop && !onOwnDomain ? { shop } : {}) });
  link.href = "/api/manifest?" + q;
  let touch = document.querySelector("link[rel=apple-touch-icon]");
  if (!touch) { touch = document.createElement("link"); touch.rel = "apple-touch-icon"; document.head.append(touch); }
  touch.href = "/api/icon?size=192&color=" + encodeURIComponent(color);
}
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; });
clicks.install = async () => {
  if (!installEvent) return alert("Open your browser menu (⋮ or Share) and choose 'Add to Home screen'.");
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
};
if ("serviceWorker" in navigator && !new URLSearchParams(location.search).has("preview")) navigator.serviceWorker.register("/sw.js").catch(() => {});

function whatsappLink(shop, items, details, ref) {
  const lines = [`*New order - ${shop.name}*`, ...items.map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ""} × ${i.qty} = ${rupees(i.price_paise * i.qty)}`),
    `*Total: ${rupees(items.reduce((s, i) => s + i.price_paise * i.qty, 0))}*`, "",
    `Name: ${details.name}`, `Phone: ${details.phone}`, `Address: ${details.address}`, `Ref: ${ref}`];
  return `https://wa.me/91${shop.whatsapp}?text=${encodeURIComponent(lines.join("\n"))}`;
}
