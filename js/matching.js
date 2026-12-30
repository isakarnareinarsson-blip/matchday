// Pairs ESPN's teams and players with FPL's, which use different ids and spellings.

// Only the clubs where the two sources use different abbreviations.
const TEAM_ALIASES = { MNC: "MCI", MAN: "MUN", NOT: "NFO", NOTT: "NFO", BRI: "BHA", SPU: "TOT" };

export function findFixture(match, fpl) {
  const team = (t) => fpl.teams.find((x) => x.short === (TEAM_ALIASES[t.abbr] ?? t.abbr))?.id;
  const home = team(match.home), away = team(match.away);
  if (!home || !away) return null;
  return fpl.fixtures.find((f) => f.home === home && f.away === away) ?? null;
}

const SPECIAL = { ø: "o", æ: "ae", å: "a", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i", œ: "oe" };
export const words = (name) =>
  name.toLowerCase().replace(/[øæåßłđðþıœ]/g, (c) => SPECIAL[c])
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.]/g, "").split(/[^a-z]+/).filter(Boolean);

function score(name, p) {
  const a = words(name), full = words(p.full), web = words(p.name);
  if (a.join() === full.join()) return 100;
  const shared = a.filter((w) => w.length > 1 && full.includes(w)).length;
  const lastMatches = full.includes(a.at(-1)) || web.includes(a.at(-1));
  let s = shared * 20 + (lastMatches ? 15 : 0);
  if (web.length && web.every((w) => w.length === 1 || a.includes(w))) s += 20;
  if (a[0][0] === full[0][0]) s += 5;
  return s;
}

/** Returns Map(ESPN player id -> FPL player), pairing the most certain names first. */
export function matchPlayers(match, lineups, fpl, fixture) {
  const inGame = fpl.players.filter((p) => p.games.some((g) => g.fixture === fixture.id));
  const pairs = [];
  for (const side of ["home", "away"]) {
    for (const person of lineups[side]?.players ?? []) {
      for (const p of inGame) {
        // A player who has since moved club is still considered, with less weight.
        const sameTeam = p.team === fixture[side];
        const opponent = p.team === fixture[side === "home" ? "away" : "home"];
        const s = score(person.name, p) + (sameTeam ? 5 : 0);
        if (!opponent && s >= (sameTeam ? 30 : 60)) pairs.push({ s, id: person.id, p });
      }
    }
  }
  pairs.sort((x, y) => y.s - x.s);
  const result = new Map(), used = new Set();
  for (const { id, p } of pairs) {
    if (result.has(id) || used.has(p.id)) continue;
    result.set(id, p);
    used.add(p.id);
  }
  return result;
}
