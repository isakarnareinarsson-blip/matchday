// The prediction game's rules, kept free of network and database code so they can be tested.
const HOUR = 3600e3;

const outcome = (home, away) => (home > away ? "1" : home < away ? "2" : "X");

/** Premier League: a fixture from our matchday-fpl relay. teams is a Map of FPL team id -> team. */
export function fromFpl(f, teams) {
  const side = (id, score) => {
    const t = teams.get(id);
    return { id: String(id), name: t.name, logo: `https://resources.premierleague.com/premierleague/badges/70/t${t.code}.png`, score: score ?? 0 };
  };
  const state = f.over ? "finished" : f.started ? "live" : "upcoming";
  const kickoff = new Date(f.kickoff).toISOString();
  return {
    id: `pl-${f.code}`, league: "eng.1", round: f.gw, kickoff, locks_at: kickoff, time_tbc: f.timeTbc, state,
    label: state === "finished" ? "FT" : state === "live" ? `${f.minutes}'` : "",
    home: side(f.home, f.homeScore), away: side(f.away, f.awayScore),
    result: state === "finished" ? outcome(f.homeScore, f.awayScore) : null,
  };
}

/** Danish Superliga: one whole round from TheSportsDB. */
export function fromSportsDb(events) {
  const at = (e) => new Date(`${e.strTimestamp}Z`);
  // Until kick-offs are confirmed, every match in a round gets the same placeholder time.
  const placeholder = events.length > 1 && events.every((e) => e.strTimestamp === events[0].strTimestamp);
  return events.filter((e) => e.strTimestamp).map((e) => {
    const s = e.strStatus ?? "NS", kickoff = at(e).toISOString();
    const state = e.strPostponed === "yes" || /^(PST|CANC|ABD|SUSP|AWD|WO)$/.test(s) ? "off"
      : /^(FT|AET|PEN|Match Finished)$/.test(s) ? "finished" : /^(NS|TBD|Not Started|)$/.test(s) ? "upcoming" : "live";
    const side = (n) => ({ id: String(e[`id${n}Team`]), name: e[`str${n}Team`], logo: e[`str${n}TeamBadge`] ? `${e[`str${n}TeamBadge`]}/tiny` : "", score: Number(e[`int${n}Score`]) || 0 });
    const home = side("Home"), away = side("Away");
    return {
      id: `dk-${e.idEvent}`, league: "den.1", round: Number(e.intRound), kickoff, time_tbc: placeholder && state === "upcoming",
      locks_at: placeholder ? fridayNoon(at(e)).toISOString() : kickoff, state,
      label: state === "finished" ? "FT" : state === "live" ? s : state === "off" ? "Postponed" : "",
      home, away, result: state === "finished" ? outcome(home.score, away.score) : null,
    };
  });
}

/** Friday 12:00 UTC on or before the date: safely ahead of a weekend round's first match. */
export function fridayNoon(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 2) % 7));
  return d < date ? d : new Date(+d - 7 * 24 * HOUR);
}

/** Groups matches by round number, in order. */
export function toRounds(matches) {
  const rounds = new Map();
  for (const m of matches) rounds.set(m.round, [...(rounds.get(m.round) ?? []), m]);
  return [...rounds].sort(([a], [b]) => a - b).map(([number, list]) => ({
    number, matches: list.sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff) || a.id.localeCompare(b.id)),
  }));
}

/** The round to show first: the earliest one still being played or yet to start. */
export function currentRound(rounds, now = Date.now()) {
  const i = rounds.findIndex((r) => r.matches.some((m) =>
    (m.state === "live" || m.state === "upcoming") && +new Date(m.kickoff) > now - 6 * HOUR));
  return i < 0 ? rounds.length - 1 : i;
}

export const isLocked = (m, now = Date.now()) => m.state !== "upcoming" || +new Date(m.locks_at) <= now;

/** Seasons run from 1 July, so the score table starts afresh every summer. */
export const seasonYear = (now = new Date()) => now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
export const seasonStart = (now = new Date()) => `${seasonYear(now)}-07-01T00:00:00Z`;

export const cleanName = (v) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
export const validName = (n) => /^[\p{L}\p{N} ._-]{2,20}$/u.test(n);
export const validPin = (p) => /^\d{4,8}$/.test(String(p ?? ""));
