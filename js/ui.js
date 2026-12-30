// Small helpers shared by the pages.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
export const fromKey = (k) => new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8));
export const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
export const isDay = (k) => /^\d{8}$/.test(k ?? "") && dayKey(fromKey(k)) === k;
export const time = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const longDate = (d) => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
export const shortDate = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const crest = (t, cls = "crest") => `<img class="${cls}" src="${esc(t.logo)}" alt="" loading="lazy" width="24" height="24">`;
export const empty = (title, text = "") => `<div class="empty"><strong>${esc(title)}</strong>${text ? `<p>${esc(text)}</p>` : ""}</div>`;
export const tabs = (items, active) => `<nav class="tabs" aria-label="Sections">${items.map(([href, label, id]) =>
  `<a href="${href}" ${id === active ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
