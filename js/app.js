import { LEAGUES, FPL_LEAGUE, LIVE_REFRESH, IDLE_REFRESH, FPL_REFRESH, PASSCODE_HASH } from "./config.js";
import { getMatches, getMatch, getTable } from "./espn.js";
import { getGameweek, reasonName } from "./fpl.js";
import { findFixture, matchPlayers } from "./matching.js";
import { esc, dayKey, fromKey, addDays, isDay, time, longDate, shortDate, crest, empty, tabs } from "./ui.js";
import { predictPage, predictClick, predictSubmit } from "./predict.js";
import { favourites, toggleFavourite, fingerprint, remembered, remember } from "./store.js";

const $ = (sel) => document.querySelector(sel);
const view = $("#view"), sheet = $("#sheet");
const leagueById = new Map(LEAGUES.map((l) => [l.id, l]));

// ---------- helpers ----------
const loading = `<div class="skeleton" role="status" aria-label="Loading">${"<i></i>".repeat(8)}</div>`;
const star = (kind, id, name) => {
  const on = favourites[kind].has(id);
  return `<button class="star" data-star="${kind}" data-id="${esc(id)}" aria-pressed="${on}" aria-label="Favourite ${esc(name)}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/></svg></button>`;
};
/** Replaces the page only if something changed, keeping keyboard focus where it was. */
function show(html) {
  if (view.dataset.html === html) return;
  const all = () => [...view.querySelectorAll("a,button,select")];
  const index = all().indexOf(document.activeElement);
  view.innerHTML = html;
  view.dataset.html = html;
  if (index >= 0) all()[index]?.focus({ preventScroll: true });
}

// ---------- match rows ----------
const lastScores = new Map(), flashUntil = new Map();
function noticeGoals(matches) {
  for (const m of matches) {
    const before = lastScores.get(m.id);
    if (before && m.status.state === "live") {
      for (const side of ["home", "away"]) {
        if (m[side].score > before[side]) flashUntil.set(m.id + side, Date.now() + LIVE_REFRESH - 2e3);
      }
    }
    lastScores.set(m.id, { home: m.home.score, away: m.away.score });
  }
}
const flashing = (m, side) => (flashUntil.get(m.id + side) ?? 0) > Date.now();

function matchRow(m, { withLeague = false, withDate = false } = {}) {
  const { state, label } = m.status;
  const played = state === "live" || state === "finished";
  const when = state === "upcoming" ? (m.timeTbc ? "TBC" : time(m.kickoff)) : state === "off" ? "Off" : label;
  const team = (side) => {
    const t = m[side], other = m[side === "home" ? "away" : "home"];
    const lost = state === "finished" && (t.pens != null && other.pens != null ? Number(t.pens) < Number(other.pens) : t.score < other.score);
    const goal = flashing(m, side);
    return `<span class="side ${lost ? "lost" : ""} ${goal ? "goal" : ""}">${crest(t)}<span class="name">${esc(t.name)}</span>
      ${goal ? '<b class="goal-tag">Goal</b>' : ""}
      ${played ? `<span class="score">${t.score}${t.pens != null ? `<small>(${esc(t.pens)})</small>` : ""}</span>` : ""}</span>`;
  };
  const sub = [withLeague && leagueById.get(m.league)?.name, withDate && shortDate(new Date(m.kickoff)), state === "off" && label].filter(Boolean).join(", ");
  return `<a class="match ${state}" href="#/match/${m.league}/${esc(m.id)}">
    <span class="when">${esc(when)}</span>
    <span class="sides">${team("home")}${team("away")}${sub ? `<span class="note">${esc(sub)}</span>` : ""}</span></a>`;
}

// ---------- home ----------
const dayCache = new Map(); // "day|league" -> {matches, at, failed}
async function loadDay(day) {
  const now = Date.now();
  await Promise.all(LEAGUES.map(async (l) => {
    const key = `${day}|${l.id}`, hit = dayCache.get(key);
    // Leagues with nothing on are asked for less often, to go easy on the free feed.
    const busy = hit?.matches.some((m) => m.status.state === "live" ||
      (m.status.state === "upcoming" && new Date(m.kickoff) - now < 60e3 && now - new Date(m.kickoff) < 4 * 3600e3));
    if (hit && !hit.failed && now - hit.at < (busy ? LIVE_REFRESH : IDLE_REFRESH) - 5e3) return;
    try {
      const matches = await getMatches(l.id, day);
      noticeGoals(matches);
      dayCache.set(key, { matches, at: now, failed: false });
    } catch {
      dayCache.set(key, { matches: hit?.matches ?? [], at: hit?.at ?? now, failed: true });
    }
  }));
}

function homeHtml(day) {
  const today = dayKey(new Date());
  const names = { [today]: "Today", [addDays(today, -1)]: "Yesterday", [addDays(today, 1)]: "Tomorrow" };
  const results = LEAGUES.map((l) => ({ l, ...dayCache.get(`${day}|${l.id}`) }));
  const all = results.flatMap((r) => r.matches ?? []);
  const isFav = (m) => favourites.teams.has(m.home.id) || favourites.teams.has(m.away.id);
  const favs = all.filter(isFav);
  const live = all.filter((m) => !isFav(m) && m.status.state === "live");
  const shown = new Set([...favs, ...live]);
  const order = [...results].sort((a, b) => favourites.leagues.has(b.l.id) - favourites.leagues.has(a.l.id));
  const failed = results.filter((r) => r.failed).map((r) => r.l.name);

  const days = [-2, -1, 0, 1, 2].map((n) => addDays(day, n)).map((k) => {
    const d = fromKey(k);
    return `<a href="#/day/${k}" ${k === day ? 'aria-current="date"' : ""}><span>${names[k] ?? d.toLocaleDateString("en-GB", { weekday: "short" })}</span><b>${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "short" })}</b></a>`;
  }).join("");
  const special = (title, list, cls = "") => list.length ? `<section class="group ${cls}"><header><h2>${title}</h2></header>${list.map((m) => matchRow(m, { withLeague: true })).join("")}</section>` : "";
  const groups = order.map(({ l, matches = [] }) => {
    const rest = matches.filter((m) => !shown.has(m));
    return rest.length ? `<section class="group"><header><a href="#/league/${l.id}/table"><span class="code">${l.code}</span><h2>${l.name}</h2></a>${star("leagues", l.id, l.name)}</header>${rest.map((m) => matchRow(m)).join("")}</section>` : "";
  }).join("");

  return `<h1 class="sr">Matches on ${longDate(fromKey(day))}</h1>
    <nav class="days" aria-label="Choose day"><a class="arrow" href="#/day/${addDays(day, -1)}" aria-label="Previous day">‹</a>${days}<a class="arrow" href="#/day/${addDays(day, 1)}" aria-label="Next day">›</a></nav>
    ${failed.length ? `<p class="warn">Couldn't update ${esc(failed.join(", "))}. Trying again shortly.</p>` : ""}
    ${special("Favourites", favs)}${special("Live now", live, "live-group")}${groups}
    ${all.length || failed.length ? "" : empty("No matches this day", "Use the arrows to look at another day.")}`;
}

async function home(day, alive) {
  await loadDay(day);
  if (!alive()) return;
  const draw = () => show(homeHtml(day));
  draw();
  return { redraw: draw, live: LEAGUES.some((l) => dayCache.get(`${day}|${l.id}`)?.matches.some((m) =>
    m.status.state === "live" || (m.status.state === "upcoming" && new Date(m.kickoff) - Date.now() < LIVE_REFRESH))) };
}

// ---------- leagues ----------
function leagues() {
  const sorted = [...LEAGUES].sort((a, b) => favourites.leagues.has(b.id) - favourites.leagues.has(a.id));
  show(`<h1>Leagues</h1><div class="group">${sorted.map((l) => `<div class="league-row"><a href="#/league/${l.id}/table"><span class="code">${l.code}</span><span><b>${l.name}</b><small>${l.country}</small></span></a>${star("leagues", l.id, l.name)}</div>`).join("")}</div>`);
  return { redraw: leagues };
}

const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c : "transparent");
function tableHtml(groups) {
  if (!groups.length) return empty("No table yet", "It appears once the competition starts.");
  const zones = new Map(groups.flatMap((g) => g.rows).filter((r) => r.zone).map((r) => [r.zone.text, r.zone.color]));
  return groups.map((g) => `${groups.length > 1 ? `<h2 class="table-name">${esc(g.name)}</h2>` : ""}
    <div class="group"><table class="standings"><thead><tr><th>#</th><th class="team">Team</th><th><abbr title="Played">P</abbr></th><th class="wide"><abbr title="Won">W</abbr></th><th class="wide"><abbr title="Drawn">D</abbr></th><th class="wide"><abbr title="Lost">L</abbr></th><th class="wide">Goals</th><th><abbr title="Goal difference">GD</abbr></th><th><abbr title="Points">Pts</abbr></th><th><span class="sr">Favourite</span></th></tr></thead>
    <tbody>${g.rows.map((r) => `<tr class="${favourites.teams.has(r.id) ? "fav" : ""}"><td class="rank" style="--zone:${safeColor(r.zone?.color)}">${r.rank}</td><td class="team"><span>${crest(r)}<span class="name">${esc(r.name)}</span></span></td><td>${esc(r.played)}</td><td class="wide">${esc(r.won)}</td><td class="wide">${esc(r.drawn)}</td><td class="wide">${esc(r.lost)}</td><td class="wide">${esc(r.scored)}:${esc(r.conceded)}</td><td>${esc(r.diff)}</td><td class="pts">${esc(r.points)}</td><td class="star-cell">${star("teams", r.id, r.name)}</td></tr>`).join("")}</tbody></table></div>`).join("")
    + (zones.size ? `<ul class="zones">${[...zones].map(([text, color]) => `<li><i style="background:${safeColor(color)}"></i>${esc(text)}</li>`).join("")}</ul>` : "");
}

const monthKey = (offset) => { const d = new Date(); return dayKey(new Date(d.getFullYear(), d.getMonth() + offset, 1)).slice(0, 6); };
const monthsShown = new Map(); // how far back/forward the visitor has asked for
async function league(id, tab, alive) {
  const l = leagueById.get(id);
  let body, live = false;
  let draw;
  if (tab === "table") {
    const groups = await getTable(id);
    body = () => tableHtml(groups);
  } else {
    const past = tab === "results", key = `${id}|${tab}`;
    const load = async (from, to) => {
      const months = Array.from({ length: to - from }, (_, i) => monthKey(past ? -(from + i) : from + i));
      return (await Promise.all(months.map((m) => getMatches(id, m)))).flat()
        .filter((m) => past ? m.status.state === "finished" : m.status.state !== "finished");
    };
    let count = monthsShown.get(key) ?? 2, found = await load(0, count);
    // Look further during a winter or summer break, so the page isn't empty.
    if (!found.length && count < 5) { found = await load(count, 5); count = 5; monthsShown.set(key, 5); }
    const list = found
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff) * (past ? -1 : 1));
    live = list.some((m) => m.status.state === "live" || (m.status.state === "upcoming" && !m.timeTbc && Math.abs(new Date(m.kickoff) - Date.now()) < IDLE_REFRESH));
    const days = Map.groupBy ? Map.groupBy(list, (m) => dayKey(new Date(m.kickoff))) : list.reduce((map, m) => {
      const k = dayKey(new Date(m.kickoff)); return map.set(k, [...(map.get(k) ?? []), m]);
    }, new Map());
    const html = ([...days].map(([k, ms]) => `<section class="group"><header><h2>${longDate(fromKey(k))}</h2></header>${ms.map((m) => matchRow(m)).join("")}</section>`).join("")
      || empty(past ? "No recent results" : "No fixtures scheduled yet"))
      + (count < 10 ? `<button class="more" data-more="${key}">${past ? "Show earlier results" : "Show later fixtures"}</button>` : "");
    body = () => html;
  }
  if (!alive()) return;
  draw = () => show(`<div class="title"><div><small>${l.country}</small><h1>${l.name}</h1></div>${star("leagues", id, l.name)}</div>
    ${tabs([["table", "Table"], ["fixtures", "Fixtures"], ["results", "Results"]].map(([t, n]) => [`#/league/${id}/${t}`, n, t]), tab)}${body()}`);
  draw();
  return { redraw: draw, live };
}

// ---------- match ----------
const ICONS = {
  goal: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m12 7.5 4.3 3.1-1.6 5h-5.4l-1.6-5zM12 3v4.5m9 3-4.7.1m1 9-2.6-4M6.7 19.6l2.6-4M3 10.5l4.7.1"/></svg>',
  miss: '<svg viewBox="0 0 24 24" class="bad"><circle cx="12" cy="12" r="9"/><path d="m8.5 8.5 7 7m0-7-7 7"/></svg>',
  yellow: '<i class="card yellow"></i>', red: '<i class="card red"></i>',
  sub: '<svg viewBox="0 0 24 24" class="swap"><path d="M7 20V5M3.5 8.5 7 5l3.5 3.5M17 4v15m-3.5-3.5L17 19l3.5-3.5"/></svg>',
};
const KIND = { goal: "Goal", miss: "Missed penalty", yellow: "Yellow card", red: "Red card", sub: "Substitution" };

function summaryHtml(m) {
  const facts = [m.venue, m.crowd && `${m.crowd.toLocaleString("en-GB")} spectators`].filter(Boolean).join(", ");
  const list = m.events.length ? `<ol class="events">${m.events.map((e) => e.kind === "break"
    ? `<li class="break"><span>${esc(e.who)}</span></li>`
    : `<li class="${e.team === m.away.id ? "away" : "home"} ${e.kind}"><b class="minute">${esc(e.minute)}</b><span class="icon" role="img" aria-label="${KIND[e.kind]}">${ICONS[e.kind]}</span><span class="text"><b>${esc(e.who)}</b>${e.extra ? `<small>${esc(e.extra)}</small>` : ""}</span></li>`).join("")}</ol>`
    : empty(m.status.state === "upcoming" ? "Not started yet" : "Nothing to report yet", m.status.state === "upcoming" ? "Goals, cards and substitutions appear here once it starts." : "");
  return `<div class="group">${list}</div>${facts ? `<p class="facts">${esc(facts)}</p>` : ""}`;
}

const pointsBadge = (n) => `<span class="fpl ${n >= 8 ? "great" : n <= 0 ? "low" : ""}">${n}<span class="sr"> FPL points</span></span>`;
const gamePoints = (p, fixture) => p.games.find((g) => g.fixture === fixture.id);

// Sorts a team into its formation's lines using each player's position.
const depth = (pos) => /^(CD|LB|RB)/.test(pos) ? 0 : /^(SW|DM)/.test(pos) ? 1 : /^(CM|LM|RM)/.test(pos) ? 2 : /^AM/.test(pos) ? 3 : pos === "F" ? 5 : 4;
const across = (pos) => /-L$/.test(pos) ? -1 : /-R$/.test(pos) || pos === "RCF" ? 1 : pos === "LCF" ? -1 : /^L/.test(pos) ? -2 : /^R/.test(pos) ? 2 : 0;
function toLines(lineup) {
  const starters = lineup?.players.filter((p) => p.starter) ?? [];
  const sizes = (lineup?.formation ?? "").split("-").map(Number);
  const keeper = starters.find((p) => p.pos === "G");
  if (starters.length !== 11 || !keeper || sizes.reduce((a, b) => a + b, 0) !== 10) return null;
  const outfield = starters.filter((p) => p !== keeper).sort((a, b) => depth(a.pos) - depth(b.pos));
  const lines = sizes.map((n) => outfield.splice(0, n).sort((a, b) => across(a.pos) - across(b.pos)));
  return [[keeper], ...lines];
}

function pitchHtml(m, fpl) {
  const home = toLines(m.lineups.home), away = toLines(m.lineups.away);
  if (!home || !away) return "";
  const person = (p) => {
    const n = (name) => p.stats.find((s) => s.name === name)?.value ?? 0, f = fpl?.players.get(p.id);
    const goals = n("totalGoals");
    return `<button class="spot" data-player="${esc(p.id)}"><span class="shirt">${esc(p.number)}${n("redCards") ? ICONS.red : n("yellowCards") ? ICONS.yellow : ""}${goals ? `<i class="ball">${ICONS.goal}${goals > 1 ? goals : ""}</i>` : ""}</span><span class="name">${esc(p.short.replace(/^\S+\.\s+/, ""))}</span>${f ? pointsBadge(gamePoints(f, fpl.fixture).points) : ""}</button>`;
  };
  const line = (players) => `<div class="line">${players.map(person).join("")}</div>`;
  const label = (side) => `<div class="pitch-team">${crest(m[side])}<b>${esc(m[side].name)}</b><span>${esc(m.lineups[side].formation)}</span></div>`;
  // The home team plays downwards, so its left side is on the viewer's right.
  return `<section class="pitch-wrap" aria-label="Formations">${label("home")}<div class="pitch"><div class="half home">${home.map((l) => line([...l].reverse())).join("")}</div><div class="half away">${[...away].reverse().map(line).join("")}</div></div>${label("away")}</section>`;
}

function lineupsHtml(m, fpl) {
  if (!m.lineups.home && !m.lineups.away) return empty("No lineups yet", "Teams are usually announced about an hour before kick-off.");
  const side = (key) => {
    const l = m.lineups[key];
    if (!l) return `<section class="group">${empty("Not announced")}</section>`;
    const row = (p) => {
      const f = fpl?.players.get(p.id), played = p.starter || p.cameOn;
      const n = (name) => p.stats.find((s) => s.name === name)?.value ?? 0;
      const marks = ICONS.goal.repeat(n("totalGoals")) + (n("redCards") ? ICONS.red : n("yellowCards") ? ICONS.yellow : "") + (p.cameOn || p.wentOff ? ICONS.sub : "");
      return `<button class="player ${played ? "" : "unused"}" data-player="${esc(p.id)}"><span class="num">${esc(p.number)}</span><span class="name">${esc(p.short)}</span><span class="marks" aria-hidden="true">${marks}</span>${f && played ? pointsBadge(gamePoints(f, fpl.fixture).points) : ""}</button>`;
    };
    return `<section class="group lineup"><header>${crest(m[key])}<h2>${esc(m[key].name)}</h2><span>${esc(l.formation)}</span></header>${l.players.filter((p) => p.starter).map(row).join("")}<h3>Bench</h3>${l.players.filter((p) => !p.starter).map(row).join("")}</section>`;
  };
  const pitch = pitchHtml(m, fpl);
  const note = m.league !== FPL_LEAGUE ? "Tap a player for match stats." : fpl?.error ? `${fpl.error}. Lineups still work.`
    : fpl?.players?.size ? "Green numbers are FPL points. Tap a player to see why. Bonus points are added after the match." : "FPL points appear once the match starts.";
  return `<p class="hint">${esc(note)}</p>${pitch}<div class="lineups">${side("home")}${side("away")}</div>`;
}

function statsHtml(m) {
  if (!m.stats.length) return empty("No stats yet", "They appear once the match is under way.");
  return `<div class="group stats">${m.stats.map((s) => {
    const total = s.home + s.away, share = total ? (s.home / total) * 100 : 50;
    return `<div class="stat"><div><b class="${s.home > s.away ? "ahead" : ""}">${esc(s.homeText)}</b><span>${esc(s.label)}</span><b class="${s.away > s.home ? "ahead" : ""}">${esc(s.awayText)}</b></div><div class="bar" aria-hidden="true"><i style="width:${share}%"></i><i style="width:${100 - share}%"></i></div></div>`;
  }).join("")}</div>`;
}

let openMatch = null; // what the player pop-up reads from
async function fplFor(m) {
  if (m.league !== FPL_LEAGUE || m.status.state === "upcoming" || m.status.state === "off") return null;
  try {
    const current = await getGameweek();
    const fixture = findFixture(m, current);
    if (!fixture?.gw) return null;
    const data = fixture.gw === current.gw ? current : await getGameweek(fixture.gw);
    return { fixture, players: matchPlayers(m, m.lineups, data, fixture) };
  } catch (err) {
    return { error: err.message };
  }
}

async function match(leagueId, id, tab, alive) {
  const m = await getMatch(leagueId, id);
  noticeGoals([m]);
  const fpl = tab === "lineups" ? await fplFor(m) : null;
  if (!alive()) return;
  const data = { ...fpl, players: fpl?.players ?? new Map() };
  openMatch = { m, fpl: data };
  const { state, label } = m.status, kickoff = new Date(m.kickoff);
  const team = (t) => `<div class="big-team">${crest(t, "big-crest")}<b>${esc(t.fullName)}</b>${star("teams", t.id, t.fullName)}</div>`;
  const middle = state === "upcoming" ? `<strong class="ko">${m.timeTbc ? "TBC" : time(m.kickoff)}</strong><small>${shortDate(kickoff)}</small>`
    : state === "off" ? `<strong class="ko">Off</strong><small>${esc(label)}</small>`
    : `<strong><span class="${flashing(m, "home") ? "goal" : ""}">${m.home.score}</span><i>-</i><span class="${flashing(m, "away") ? "goal" : ""}">${m.away.score}</span></strong>
       ${m.home.pens != null ? `<small>${esc(m.home.pens)}-${esc(m.away.pens)} on penalties</small>` : ""}<small class="${state}">${esc(state === "live" ? label : `${label}, ${shortDate(kickoff)}`)}</small>`;
  const base = `#/match/${leagueId}/${id}`;
  const draw = () => show(`<a class="back" href="${esc(cameFrom.hash)}">${esc(cameFrom.name)}</a>
    <h1 class="sr">${esc(m.home.fullName)} against ${esc(m.away.fullName)}</h1>
    <div class="scoreboard">${team(m.home)}<div class="result">${middle}</div>${team(m.away)}</div>
    ${tabs([[base, "Summary", "summary"], [`${base}/lineups`, leagueId === FPL_LEAGUE ? "Lineups & FPL" : "Lineups", "lineups"], [`${base}/stats`, "Stats", "stats"]], tab)}
    ${tab === "lineups" ? lineupsHtml(m, data) : tab === "stats" ? statsHtml(m) : summaryHtml(m)}`);
  draw();
  const soon = state === "upcoming" && !m.timeTbc && kickoff - Date.now() < IDLE_REFRESH;
  return { redraw: draw, live: state === "live" || soon };
}

// ---------- FPL page ----------
const whyRows = (game) => game.why.map(([id, value, pts]) => `<li><span>${esc(reasonName(id))}</span><span>${esc(value)}</span><b>${pts > 0 ? "+" : ""}${pts}</b></li>`).join("");
let openFpl = null, posFilter = "All";
async function fplPage(gw, alive) {
  const data = await getGameweek(gw);
  if (!alive()) return;
  openFpl = data;
  const teams = new Map(data.teams.map((t) => [t.id, t]));
  const draw = () => {
    const list = data.players.filter((p) => p.games.some((g) => g.why.some(([id, v]) => id === "minutes" && v > 0)) && (posFilter === "All" || p.pos === posFilter))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 50);
    const opponents = (p) => p.games.map((g) => {
      const f = data.fixtures.find((x) => x.id === g.fixture);
      if (!f) return "";
      return p.team === f.home ? `v ${teams.get(f.away)?.short}` : p.team === f.away ? `at ${teams.get(f.home)?.short}` : "";
    }).filter(Boolean).join(", ");
    let place = 0;
    show(`<div class="title"><div><small>Fantasy Premier League</small><h1>Gameweek ${data.gw}</h1></div><nav class="stepper" aria-label="Choose gameweek">
      ${data.gw > 1 ? `<a class="arrow" href="#/fpl/${data.gw - 1}" aria-label="Previous gameweek">‹</a>` : ""}${data.gw < data.current ? `<a class="arrow" href="#/fpl/${data.gw + 1}" aria-label="Next gameweek">›</a>` : ""}</nav></div>
      <div class="chips" role="group" aria-label="Position">${[["All", "All"], ["GKP", "Keepers"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["FWD", "Forwards"]].map(([id, n]) => `<button data-pos="${id}" aria-pressed="${id === posFilter}">${n}</button>`).join("")}</div>
      ${list.length ? `<ol class="group ranking">${list.map((p, i) => {
        if (!i || list[i - 1].total !== p.total) place = i + 1;
        return `<li><button data-fpl="${p.id}"><span class="num">${place}</span><span class="who"><b>${esc(p.name)}</b><small>${esc([teams.get(p.team)?.name, p.pos, opponents(p)].filter(Boolean).join(", "))}</small></span>${pointsBadge(p.total)}</button></li>`;
      }).join("")}</ol>` : empty("No points yet", "They appear once this gameweek's matches start.")}`);
  };
  draw();
  const playing = data.fixtures.some((f) => f.gw === data.gw && !f.finished && f.kickoff && new Date(f.kickoff) - Date.now() < IDLE_REFRESH);
  return { redraw: draw, live: playing, every: FPL_REFRESH };
}

// ---------- pop-up ----------
function openSheet(title, subtitle, html) {
  sheet.innerHTML = `<div class="sheet-body"><div class="sheet-head"><div><h2 id="sheet-title">${esc(title)}</h2><small>${esc(subtitle)}</small></div><button data-close aria-label="Close">×</button></div>${html}</div>`;
  sheet.showModal();
}
function playerSheet(id) {
  const { m, fpl } = openMatch;
  const side = ["home", "away"].find((s) => m.lineups[s]?.players.some((p) => p.id === id));
  if (!side) return;
  const p = m.lineups[side].players.find((x) => x.id === id), f = fpl.players.get(id);
  const game = f && gamePoints(f, fpl.fixture);
  const stats = p.stats.filter((s) => !["appearances", "subIns", "shotsFaced"].includes(s.name) && (p.pos === "G" || s.name !== "saves"));
  openSheet(p.name, `${m[side].fullName}${p.starter ? "" : p.cameOn ? ", came on as substitute" : ", unused substitute"}`,
    `${game && (p.starter || p.cameOn) ? `<h3>FPL points <b>${game.points}</b></h3><ul class="why">${whyRows(game)}</ul>` : ""}
     ${stats.length && (p.starter || p.cameOn) ? `<h3>Match stats</h3><ul class="why two">${stats.map((s) => `<li><span>${esc(s.label)}</span><b>${s.value}</b></li>`).join("")}</ul>` : "<p>No stats for this player yet.</p>"}`);
}
function fplSheet(id) {
  const p = openFpl.players.find((x) => x.id === id);
  const short = new Map(openFpl.teams.map((t) => [t.id, t.name]));
  openSheet(p.full, `${short.get(p.team)}, ${p.total} points in gameweek ${openFpl.gw}`, p.games.map((g) => {
    const f = openFpl.fixtures.find((x) => x.id === g.fixture);
    return `<h3>${f ? `${esc(short.get(f.home))} v ${esc(short.get(f.away))}` : "Match"} <b>${g.points}</b></h3><ul class="why">${whyRows(g)}</ul>`;
  }).join(""));
}

// ---------- navigation and refreshing ----------
// Where the back link on a match page leads: the page you came from, or the scores.
let cameFrom = { hash: "#/", name: "Scores" };
const scrolls = new Map();
const isMatch = (hash) => hash.startsWith("#/match/");
const matchPart = (hash) => hash.split("/").slice(0, 4).join("/");
function pageName(hash) {
  const [, page, id] = hash.split("/");
  return page === "league" ? leagueById.get(id)?.name ?? "Leagues" : page === "fpl" ? "FPL" : page === "predict" ? "Predict" : "Scores";
}
let here = location.hash || "#/", scrollTarget = null;
function moved() {
  const from = here;
  here = location.hash || "#/";
  if (sheet.open) sheet.close();
  if (isMatch(from) && isMatch(here) && matchPart(from) === matchPart(here)) return refresh(true); // only changed tab
  if (!isMatch(from)) {
    scrolls.set(from, scrollY);
    if (isMatch(here)) cameFrom = { hash: from, name: pageName(from) };
  }
  scrollTarget = isMatch(from) ? scrolls.get(here) ?? 0 : 0; // coming back: return to the same spot
  if (!scrollTarget) scrollTo(0, 0);
  refresh(true);
}

let visit = 0, timer, current = null, loadedAt = 0;
function route() {
  const [page, a, b, c] = location.hash.replace(/^#\/?/, "").split("/");
  if (page === "leagues") return ["leagues", leagues];
  if (page === "predict") return ["predict", (alive) => predictPage(a, b, alive, show)];
  if (page === "fpl") return ["fpl", (alive) => fplPage(/^\d{1,2}$/.test(a ?? "") ? Number(a) : undefined, alive)];
  if (page === "league" && leagueById.has(a)) return ["leagues", (alive) => league(a, ["fixtures", "results"].includes(b) ? b : "table", alive)];
  if (page === "match" && leagueById.has(a) && /^\d+$/.test(b ?? "")) return ["home", (alive) => match(a, b, ["lineups", "stats"].includes(c) ? c : "summary", alive)];
  return ["home", (alive) => home(page === "day" && isDay(a) ? a : dayKey(new Date()), alive)];
}

async function refresh(isNew = false) {
  clearTimeout(timer);
  const mine = ++visit, alive = () => mine === visit;
  const [section, draw] = route();
  if (isNew) {
    current = null;
    document.querySelectorAll("[data-nav]").forEach((a) => a.dataset.nav === section ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
    timer = setTimeout(() => alive() && show(loading), 250); // skip the flicker when data is quick
  }
  let next = LIVE_REFRESH;
  try {
    const result = await draw(alive);
    if (!alive()) return;
    clearTimeout(timer);
    current = result;
    if (scrollTarget) { scrollTo(0, scrollTarget); scrollTarget = null; }
    loadedAt = Date.now();
    next = result?.live ? result.every ?? LIVE_REFRESH : IDLE_REFRESH;
    $("#updated").textContent = `Updated ${time(new Date())}`;
  } catch (err) {
    if (!alive()) return;
    clearTimeout(timer);
    console.error(err);
    $("#updated").textContent = "Update failed, retrying";
    if (!current) show(`${empty("Couldn't load this page", err.name === "TimeoutError" || err.name === "TypeError" ? "Check your connection." : err.message)}<button class="more" data-retry>Try again</button>`);
    else current.redraw();
  }
  // A match due to start should flip to live promptly, so never sleep past the next minute on the home page.
  timer = setTimeout(() => { if (!document.hidden) refresh(); }, section === "home" ? Math.min(next, 60e3) : next);
}

function start() {
  $("#gate").hidden = true;
  $("#app").hidden = false;
  addEventListener("hashchange", moved);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - loadedAt > 15e3) refresh(); });
  addEventListener("online", () => refresh());
  view.addEventListener("submit", (e) => { e.preventDefault(); predictSubmit(e.target, () => refresh(true)); });
  view.addEventListener("click", (e) => {
    // Match tabs replace each other in the history, so the browser's back button leaves the match too.
    const tab = e.target.closest(".tabs a");
    if (tab && isMatch(here) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); location.replace(tab.hash); return; }
    const b = e.target.closest("button");
    if (!b) return;
    if (predictClick(b, () => current?.redraw(), () => refresh(true))) return;
    if (b.dataset.star) { toggleFavourite(b.dataset.star, b.dataset.id); current?.redraw(); }
    else if (b.dataset.player) playerSheet(b.dataset.player);
    else if (b.dataset.fpl) fplSheet(Number(b.dataset.fpl));
    else if (b.dataset.pos) { posFilter = b.dataset.pos; current?.redraw(); }
    else if (b.dataset.more) { monthsShown.set(b.dataset.more, (monthsShown.get(b.dataset.more) ?? 2) + 2); b.disabled = true; b.textContent = "Loading"; delete view.dataset.html; refresh(); }
    else if ("retry" in b.dataset) refresh(true);
  });
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) sheet.close(); });
  view.addEventListener("error", (e) => { 
    if (e.target.tagName !== "IMG") return;
    if (e.target.src.includes("/500-dark/")) e.target.src = e.target.src.replace("/500-dark/", "/500/");
    else e.target.style.visibility = "hidden";
  }, true);
  refresh(true);
}

if (remembered() === PASSCODE_HASH) start();
else {
  $("#gate").hidden = false;
  $("#gate form").addEventListener("submit", async (e) => {
    e.preventDefault();
    let hash;
    try { hash = await fingerprint($("#code").value); }
    catch { $("#gate-error").textContent = "Open this page with https:// to sign in."; return; }
    if (hash === PASSCODE_HASH) { remember(hash); start(); }
    else { $("#gate-error").textContent = "That code isn't right. Try again."; $("#code").select(); }
  });
}
