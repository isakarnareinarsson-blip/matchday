import { FPL_URL, FPL_REFRESH } from "./config.js";

const cache = new Map();

export async function getGameweek(gw = "") {
  if (!FPL_URL) throw new Error("FPL points aren't connected yet");
  const hit = cache.get(gw);
  if (hit && Date.now() - hit.at < FPL_REFRESH - 5e3) return hit.data;
  try {
    const res = await fetch(`${FPL_URL}?gw=${gw}`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Relay answered ${res.status}`);
    const data = await res.json();
    cache.set(gw, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) return hit.data; // slightly old points beat no points
    console.error(err);
    throw new Error("FPL is unavailable right now");
  }
}

const NAMES = {
  minutes: "Minutes played", goals_scored: "Goals", assists: "Assists", clean_sheets: "Clean sheet",
  goals_conceded: "Goals conceded", own_goals: "Own goals", penalties_saved: "Penalties saved",
  penalties_missed: "Penalties missed", yellow_cards: "Yellow card", red_cards: "Red card",
  saves: "Saves", bonus: "Bonus", defensive_contribution: "Defensive contribution",
};
export const reasonName = (id) => NAMES[id] ?? id.replaceAll("_", " ");
