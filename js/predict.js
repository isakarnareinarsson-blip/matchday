// The 1X2 prediction game: join, pick each match of a round, and compare in the score table.
import { LEAGUES, PREDICT_LEAGUES, PREDICT_URL } from "./config.js";
import { esc, time, shortDate, crest, empty, tabs } from "./ui.js";

const KEY = "matchday.player";
let player = null;
try { player = JSON.parse(localStorage.getItem(KEY)); } catch { /* not joined on this device */ }
function setPlayer(p) {
  player = p;
  try { p ? localStorage.setItem(KEY, JSON.stringify(p)) : localStorage.removeItem(KEY); } catch { /* lasts until the page closes */ }
}

async function call(action, body = {}) {
  let res;
  try {
    res = await fetch(PREDICT_URL, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, token: player?.token, ...body }), signal: AbortSignal.timeout(20000),
    });
  } catch { throw new Error("Couldn't reach the game. Check your connection."); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) setPlayer(null);
  if (!res.ok) throw Object.assign(new Error(data.error ?? "Something went wrong. Try again."), { status: res.status });
  return data;
}

let data = null, message = "";
const pending = new Map(); // match id -> pick still being saved
const queue = new Map(); // match id -> its last save, so quick taps are saved in order

function joinHtml() {
  return `<h1>Predict</h1><p class="lead">Pick home win (1), draw (X) or away win (2) for every match in the round. Each correct pick is one point.</p>
    <form class="join group"><label>Your name<input name="name" required minlength="2" maxlength="20" autocomplete="nickname"></label>
    <label>Choose a PIN (4 to 8 digits)<input name="pin" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" type="password" autocomplete="off"></label>
    <p class="error" role="alert"></p><button class="primary">Join the game</button>
    <small>Played before? Enter the same name and PIN to carry on. Don't use your bank card or phone PIN.</small></form>`;
}

function matchHtml(m) {
  const mine = pending.get(m.id) ?? m.mine;
  const status = m.state === "upcoming" ? `${shortDate(new Date(m.kickoff))}, ${m.timeTbc ? "time not confirmed" : time(m.kickoff)}`
    : m.state === "off" ? m.label : `${m.label} ${m.home.score}-${m.away.score}`;
  const logo = (t) => t.logo ? crest(t) : "";
  const option = (pick, sign, inside) => {
    const cls = m.result === pick ? "right" : m.result && mine === pick ? "wrong" : "";
    return `<button class="pick ${cls}" data-pick="${pick}" data-match="${esc(m.id)}" aria-pressed="${mine === pick}" ${m.locked ? "disabled" : ""}><small>${sign}</small>${inside}</button>`;
  };
  const verdict = !m.result ? "" : mine === m.result ? '<b class="won">+1 point</b>' : mine ? "<b>No point</b>" : "<b>No pick</b>";
  const others = m.others.length ? `<p class="others">${m.others.map((o) => `<span class="${m.result && o.pick === m.result ? "won" : ""}">${esc(o.name)} <b>${o.pick}</b></span>`).join("")}</p>` : "";
  return `<div class="tip ${m.state}"><div class="tip-head"><span>${esc(status)}</span>${verdict}</div>
    <div class="picks" role="group" aria-label="${esc(m.home.name)} against ${esc(m.away.name)}">${option("1", "1", `${logo(m.home)}<span class="name">${esc(m.home.name)}</span>`)}${option("X", "X", '<span class="name">Draw</span>')}${option("2", "2", `${logo(m.away)}<span class="name">${esc(m.away.name)}</span>`)}</div>${others}</div>`;
}

function tableHtml() {
  const rows = [...data.table].sort((a, b) => b.league - a.league || b.round - a.round || a.name.localeCompare(b.name));
  let place = 0;
  return `<h2 class="table-name">Score table</h2><div class="group"><table class="standings scores"><thead><tr><th>#</th><th class="team">Player</th><th>Picked</th><th>Round</th><th>Season</th><th>Both leagues</th></tr></thead><tbody>${rows.map((r, i) => {
    if (!i || rows[i - 1].league !== r.league) place = i + 1;
    return `<tr class="${r.me ? "fav" : ""}"><td class="rank">${place}</td><td class="team"><span><span class="name">${esc(r.name)}${r.me ? " (you)" : ""}</span></span></td><td>${r.picks}/${data.matches.length}</td><td>${r.round}</td><td class="pts">${r.league}</td><td>${r.total}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}

function pageHtml() {
  const league = data.league, ms = data.matches;
  const picked = ms.filter((m) => pending.get(m.id) ?? m.mine).length;
  const open = ms.filter((m) => !m.locked && !(pending.get(m.id) ?? m.mine)).length;
  const dates = ms.length ? [...new Set([ms[0], ms.at(-1)].map((m) => shortDate(new Date(m.kickoff))))].join(" to ") : "";
  const early = ms.find((m) => !m.locked && m.locksAt !== m.kickoff);
  const lock = early ? `<p class="warn">Kick-off times aren't confirmed yet, so this round locks ${shortDate(new Date(early.locksAt))} at ${time(early.locksAt)}.</p>` : "";
  const step = (id, sign, name) => id ? `<a class="arrow" href="#/predict/${league}/${esc(id)}" aria-label="${name} round">${sign}</a>` : '<span class="arrow"></span>';
  return `<div class="title"><div><small>Playing as ${esc(player?.name)}</small><h1>Predict</h1></div><button class="quiet" data-leave>Sign out</button></div>
    ${tabs(PREDICT_LEAGUES.map((id) => [`#/predict/${id}`, LEAGUES.find((l) => l.id === id).name, id]), league)}
    ${message ? `<p class="warn" role="alert">${esc(message)}</p>` : ""}
    ${ms.length ? `<div class="round">${step(data.previous, "‹", "Previous")}<div><b>Round ${esc(data.round)}</b><small>${esc(dates)}</small><small>${picked} of ${ms.length} picked${open ? `, ${open} left to pick` : ""}</small></div>${step(data.next, "›", "Next")}</div>
      ${!open && data.next && ms.some((m) => m.locked) ? `<a class="more next-round" href="#/predict/${league}/${esc(data.next)}">Pick round ${esc(data.next)}</a>` : ""}
      ${lock}<div class="group">${ms.map(matchHtml).join("")}</div><p class="hint">Picks save as you tap and lock at kick-off. Friends' picks show once a match is locked.</p>`
      : empty("No round to predict yet", "The next round appears here when it's scheduled.")}
    ${tableHtml()}`;
}

export async function predictPage(leagueId, round, alive, show) {
  const league = PREDICT_LEAGUES.includes(leagueId) ? leagueId : PREDICT_LEAGUES[0];
  if (!player) { show(joinHtml()); return { redraw() {} }; }
  let fresh;
  try { fresh = await call("state", { league, round }); }
  catch (err) {
    if (err.status !== 401) throw err;
    if (alive()) show(joinHtml());
    return { redraw() {} };
  }
  if (!alive()) return;
  data = fresh;
  message = "";
  const redraw = () => show(player ? pageHtml() : joinHtml());
  redraw();
  const soon = data.matches.some((m) => m.state === "live" || (m.state === "upcoming" && Math.abs(new Date(m.kickoff) - Date.now()) < 6 * 60e3));
  return { redraw, live: soon, every: 60e3 };
}

/** Handles taps on this page. Returns true if the tap was one of ours. */
export function predictClick(button, redraw, reload) {
  if ("leave" in button.dataset) {
    call("leave").catch(() => {});
    setPlayer(null);
    reload();
    return true;
  }
  const { pick, match: id } = button.dataset;
  if (!pick) return false;
  const m = data.matches.find((x) => x.id === id), league = data.league;
  if (!m || m.locked) return true;
  pending.set(id, pick);
  message = "";
  redraw();
  const save = (queue.get(id) ?? Promise.resolve()).then(async () => {
    try {
      await call("pick", { league, match: id, pick });
      for (const x of data.matches) if (x.id === id) x.mine = pick;
    } catch (err) {
      message = err.message;
    }
    if (pending.get(id) === pick) pending.delete(id);
    if (!player) reload(); else redraw();
  });
  queue.set(id, save);
  return true;
}

export async function predictSubmit(form, reload) {
  const button = form.querySelector("button"), error = form.querySelector(".error");
  button.disabled = true;
  error.textContent = "";
  try {
    setPlayer(await call("join", { name: form.elements.name.value, pin: form.elements.pin.value }));
    reload();
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
  }
}
