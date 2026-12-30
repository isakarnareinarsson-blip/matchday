// Fetches one FPL gameweek and shrinks it to only what the app needs.
// Shared by the online relay (index.ts) and the local server (dev-server.mjs).
const FPL = "https://fantasy.premierleague.com/api/";
const cache = new Map();

async function get(path, maxAgeMs) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.data;
  try {
    const res = await fetch(FPL + path, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; matchday)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`FPL answered ${res.status}`);
    const data = await res.json();
    cache.set(path, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) return hit.data; // slightly old points beat no points
    throw err;
  }
}

/** Turns the ?gw= text into a gameweek number, null for "current", or undefined if invalid. */
export function parseGameweek(text) {
  if (text === null || text === "") return null;
  if (!/^\d{1,2}$/.test(text)) return undefined;
  const n = Number(text);
  return n >= 1 && n <= 38 ? n : undefined;
}

export async function getGameweek(wanted) {
  const [base, allFixtures] = await Promise.all([
    get("bootstrap-static/", 5 * 60e3),
    get("fixtures/", 60e3),
  ]);
  const current = (base.events.find((e) => e.is_current) ?? base.events[0]).id;
  const gw = wanted ?? current;
  const live = gw > current ? { elements: [] } : await get(`event/${gw}/live/`, 45e3);
  const people = new Map(base.elements.map((p) => [p.id, p]));
  const positions = new Map(base.element_types.map((t) => [t.id, t.singular_name_short]));

  return {
    gw,
    current,
    teams: base.teams.map((t) => ({ id: t.id, name: t.name, short: t.short_name, code: t.code })),
    // Every fixture, so a match can be traced to the gameweek it belongs to.
    fixtures: allFixtures.map((f) => ({
      id: f.id, gw: f.event, home: f.team_h, away: f.team_a, kickoff: f.kickoff_time,
      started: f.started, finished: f.finished,
      // Used by the prediction game.
      code: f.code, homeScore: f.team_h_score, awayScore: f.team_a_score, minutes: f.minutes,
      over: f.finished || f.finished_provisional, timeTbc: !!f.provisional_start_time,
    })),
    players: live.elements.flatMap((e) => {
      const p = people.get(e.id);
      if (!p || !e.explain.length) return [];
      return [{
        id: e.id, name: p.web_name, full: `${p.first_name} ${p.second_name}`,
        team: p.team, pos: positions.get(p.element_type), total: e.stats.total_points,
        games: e.explain.map((g) => ({
          fixture: g.fixture,
          points: g.stats.reduce((sum, s) => sum + s.points + (s.points_modification ?? 0), 0),
          why: g.stats.map((s) => [s.identifier, s.value, s.points + (s.points_modification ?? 0)]),
        })),
      }];
    }),
  };
}
