// The only file that knows about ESPN's (unofficial) feed. To change data source,
// replace this file and keep the shapes it returns.
const SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer/";
const TABLES = "https://site.api.espn.com/apis/v2/sports/soccer/";

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Scores feed answered ${res.status}`);
  return res.json();
}

// Crests drawn for dark backgrounds. The app falls back to the normal crest if one is missing.
const logo = (id) => `https://a.espncdn.com/i/teamlogos/soccer/500-dark/${encodeURIComponent(id)}.png`;

function toTeam(c) {
  return {
    id: String(c.team.id),
    name: c.team.shortDisplayName ?? c.team.displayName ?? "TBC",
    fullName: c.team.displayName ?? "TBC",
    abbr: c.team.abbreviation ?? "",
    logo: logo(c.team.id),
    score: Number(c.score ?? 0) || 0,
    pens: c.shootoutScore ?? null,
    form: c.form ?? "",
  };
}

/** state: "upcoming" | "live" | "finished" | "off" (postponed, cancelled, abandoned) */
function toStatus(s, kickoff) {
  const t = s.type;
  const off = /POSTPONED|CANCELED|CANCELLED|ABANDONED|SUSPENDED|FORFEIT/.exec(t.name);
  if (off) return { state: "off", label: t.description };
  if (t.state === "pre") return { state: "upcoming", label: "", kickoff };
  if (t.state === "in") return { state: "live", label: t.name === "STATUS_HALFTIME" ? "HT" : s.displayClock || t.shortDetail };
  return { state: "finished", label: t.shortDetail ?? "FT" };
}

function toMatch(id, competition, league) {
  const side = (h) => competition.competitors.find((c) => c.homeAway === h);
  const home = side("home"), away = side("away");
  if (!home || !away) return null;
  return {
    id: String(id), league, kickoff: competition.date, timeTbc: competition.timeValid === false,
    status: toStatus(competition.status, competition.date),
    home: toTeam(home), away: toTeam(away),
  };
}

/** when: "YYYYMMDD" for a day or "YYYYMM" for a month */
export async function getMatches(league, when) {
  const data = await get(`${SITE}${league}/scoreboard?dates=${when}&limit=300`);
  return (data.events ?? [])
    .map((e) => toMatch(e.id, { ...e.competitions[0], date: e.date, status: e.status }, league))
    .filter(Boolean)
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}

export async function getTable(league) {
  const data = await get(`${TABLES}${league}/standings`);
  return (data.children ?? []).filter((c) => c.standings?.entries?.length).map((c) => ({
    name: c.name,
    rows: c.standings.entries.map((e) => {
      const stat = (n) => e.stats.find((s) => s.name === n)?.displayValue ?? "0";
      return {
        id: String(e.team.id), name: e.team.shortDisplayName ?? e.team.displayName,
        logo: logo(e.team.id),
        rank: Number(stat("rank")), played: stat("gamesPlayed"), won: stat("wins"),
        drawn: stat("ties"), lost: stat("losses"), scored: stat("pointsFor"),
        conceded: stat("pointsAgainst"), diff: stat("pointDifferential"), points: stat("points"),
        zone: e.note ? { color: "#" + String(e.note.color ?? "").replace(/^#+/, ""), text: e.note.description } : null,
      };
    }).sort((a, b) => a.rank - b.rank),
  }));
}

function toEvents(keyEvents) {
  return keyEvents.flatMap((k) => {
    const type = k.type?.type ?? "";
    const names = (k.participants ?? []).map((p) => p.athlete?.displayName).filter(Boolean);
    const base = { minute: k.clock?.displayValue ?? "", team: String(k.team?.id ?? ""), who: names[0] ?? "", extra: "" };
    if (k.shootout) return []; // listed separately, see getMatch
    if (type === "own-goal") return [{ ...base, kind: "goal", extra: "Own goal" }];
    if (k.scoringPlay) {
      const how = type.startsWith("penalty") ? "Penalty" : names[1] ? `Assist: ${names[1]}` : "";
      return [{ ...base, kind: "goal", extra: how }];
    }
    if (type.startsWith("penalty")) return [{ ...base, kind: "miss", extra: type.includes("saved") ? "Penalty saved" : "Penalty missed" }];
    if (type.includes("red")) return [{ ...base, kind: "red" }];
    if (type.includes("yellow")) return [{ ...base, kind: "yellow" }];
    if (type === "substitution") return [{ ...base, kind: "sub", extra: names[1] ? `Off: ${names[1]}` : "" }];
    if (type === "halftime") return [{ ...base, kind: "break", who: "Half-time" }];
    return [];
  });
}

const PAIRS = [ // [label, made, attempted]
  ["Accurate passes", "accuratePasses", "totalPasses"],
  ["Accurate crosses", "accurateCrosses", "totalCrosses"],
  ["Accurate long balls", "accurateLongBalls", "totalLongBalls"],
  ["Tackles won", "effectiveTackles", "totalTackles"],
];
const SINGLES = {
  possessionPct: "Possession", totalShots: "Shots", shotsOnTarget: "Shots on target", blockedShots: "Blocked shots",
  wonCorners: "Corners", offsides: "Offsides", foulsCommitted: "Fouls", yellowCards: "Yellow cards",
  redCards: "Red cards", saves: "Saves", interceptions: "Interceptions", totalClearance: "Clearances",
};

function toStats(teams) {
  const by = (h) => new Map((teams.find((t) => t.homeAway === h)?.statistics ?? []).map((s) => [s.name, Number(s.displayValue)]));
  const home = by("home"), away = by("away");
  const both = (n) => Number.isFinite(home.get(n)) && Number.isFinite(away.get(n));
  const rows = Object.entries(SINGLES).filter(([n]) => both(n)).map(([n, label]) => {
    const unit = n === "possessionPct" ? "%" : "";
    return { label, home: home.get(n), away: away.get(n), homeText: home.get(n) + unit, awayText: away.get(n) + unit };
  });
  for (const [label, made, tried] of PAIRS) {
    if (!both(made) || !both(tried)) continue;
    const text = (m) => `${m.get(made)}/${m.get(tried)}` + (m.get(tried) ? ` (${Math.round((m.get(made) / m.get(tried)) * 100)}%)` : "");
    rows.push({ label, home: home.get(made), away: away.get(made), homeText: text(home), awayText: text(away) });
  }
  return rows;
}

export async function getMatch(league, id) {
  const data = await get(`${SITE}${league}/summary?event=${encodeURIComponent(id)}`);
  const match = toMatch(id, data.header.competitions[0], league);
  if (!match) throw new Error("Match not found");
  const lineups = {};
  for (const r of data.rosters ?? []) {
    if (!r.roster?.length) continue;
    lineups[r.homeAway] = {
      formation: r.formation ?? "",
      players: r.roster.map((p) => ({
        id: String(p.athlete.id), name: p.athlete.displayName, short: p.athlete.shortName ?? p.athlete.displayName,
        number: p.jersey ?? "", pos: p.position?.abbreviation ?? "", starter: !!p.starter,
        cameOn: !!p.subbedIn, wentOff: !!p.subbedOut,
        stats: (p.stats ?? []).map((s) => ({ name: s.name, label: s.displayName, value: Number(s.value) || 0 })),
      })),
    };
  }
  const shootout = (data.shootout ?? [])
    .flatMap((t) => (t.shots ?? []).map((s) => ({ ...s, team: String(t.id) })))
    .sort((a, b) => a.id - b.id)
    .map((s) => ({ minute: "Pens", team: s.team, who: s.player ?? "", kind: s.didScore ? "goal" : "miss", extra: "Shoot-out" }));
  return {
    ...match, lineups,
    events: [...toEvents(data.keyEvents ?? []), ...shootout],
    stats: match.status.state === "upcoming" ? [] : toStats(data.boxscore?.teams ?? []),
    venue: data.gameInfo?.venue?.fullName ?? "",
    crowd: data.gameInfo?.attendance || null,
  };
}
