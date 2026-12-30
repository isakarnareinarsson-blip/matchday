// Favourites and passcode memory, kept on this device only.
const KEY = "matchday.favourites";

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return { teams: new Set(saved?.teams ?? []), leagues: new Set(saved?.leagues ?? []) };
  } catch {
    return { teams: new Set(), leagues: new Set() };
  }
}
export const favourites = read();

export function toggleFavourite(kind, id) {
  const set = favourites[kind];
  set.has(id) ? set.delete(id) : set.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify({ teams: [...favourites.teams], leagues: [...favourites.leagues] }));
  } catch { /* private browsing: works until the page closes */ }
}

export async function fingerprint(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text.trim().toLowerCase()));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const remembered = () => { try { return localStorage.getItem("matchday.pass"); } catch { return null; } };
export const remember = (hash) => { try { localStorage.setItem("matchday.pass", hash); } catch { /* ask again next time */ } };
