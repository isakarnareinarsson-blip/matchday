// The 1X2 prediction game. Match times and results are fetched here, never taken from the browser,
// so nobody can pick late or invent a result.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanName, currentRound, fromFpl, fromSportsDb, isLocked, seasonStart, seasonYear, toRounds, validName, validPin } from "./rules.js";

const ALLOWED = ["https://isakarnareinarsson-blip.github.io", "http://localhost:4173"];
const LEAGUES = ["eng.1", "den.1"];
const GAME_START = "2026-12-30T00:00:00Z"; // rounds before the game existed aren't shown
const MAX_PLAYERS = 60;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

class Problem extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
// deno-lint-ignore no-explicit-any
function must({ data, error }: { data: any; error: any }) {
  if (error) throw error;
  return data;
}
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
async function hashPin(pin: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256));
}

async function getJson(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; matchday)" }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}
// deno-lint-ignore no-explicit-any
async function save(rows: any[]) {
  if (rows.length) must(await db.from("matchday_matches").upsert(rows));
}

// The relay is the only part that talks to FPL, so FPL gets few requests.
async function refreshPremierLeague() {
  const { teams: list, fixtures } = await getJson(`${Deno.env.get("SUPABASE_URL")}/functions/v1/matchday-fpl`);
  // deno-lint-ignore no-explicit-any
  const teams = new Map<number, any>(list.map((t: any) => [t.id, t])), day = 864e5;
  // deno-lint-ignore no-explicit-any
  await save(fixtures.filter((f: any) => {
    const from = +new Date(f.kickoff) - Date.now();
    return f.gw && f.kickoff && from > -10 * day && from < 45 * day;
  // deno-lint-ignore no-explicit-any
  }).map((f: any) => fromFpl(f, teams)));
  // A postponed match loses its gameweek until it gets a new date.
  // deno-lint-ignore no-explicit-any
  const postponed = fixtures.filter((f: any) => !f.gw).map((f: any) => `pl-${f.code}`);
  if (postponed.length) must(await db.from("matchday_matches").update({ state: "off", label: "Postponed", result: null }).in("id", postponed));
}

async function refreshDenmark(full: boolean) {
  const year = seasonYear();
  const known = must(await db.from("matchday_matches").select("round,state,kickoff").eq("league", "den.1").gte("kickoff", seasonStart()).order("round"));
  // deno-lint-ignore no-explicit-any
  const open = known.find((m: any) => (m.state === "upcoming" || m.state === "live") && +new Date(m.kickoff) > Date.now() - 30 * 864e5);
  const now = open?.round ?? (known.length ? known.at(-1).round : year === 2026 ? 18 : 1); // the game began before round 18 of 2026-27
  const rounds = full ? [now - 1, now, now + 1, now + 2, now + 3].filter((r) => r > 0) : [now];
  for (const r of rounds) {
    const { events } = await getJson(`https://www.thesportsdb.com/api/v1/json/123/eventsround.php?id=4340&r=${r}&s=${year}-${year + 1}`);
    await save(fromSportsDb(events ?? []));
  }
}

async function refresh(league: string) {
  const claim = async (key: string, seconds: number) => must(await db.rpc("matchday_claim", { p_key: `${league}:${key}`, p_seconds: seconds }));
  const full = await claim("full", 6 * 3600), quick = await claim("quick", 60);
  if (!full && !quick) return;
  try {
    await (league === "eng.1" ? refreshPremierLeague() : refreshDenmark(full));
  } catch (err) {
    console.error(league, err); // keep what we already have
    // and retry the full load in five minutes instead of six hours
    if (full) await db.from("matchday_refreshes").update({ at: new Date(Date.now() - 6 * 3600e3 + 300e3).toISOString() }).eq("key", `${league}:full`);
  }
}

async function join(body: Record<string, unknown>) {
  const name = cleanName(body.name), pin = String(body.pin ?? "");
  if (!validName(name)) throw new Problem("Use 2 to 20 letters or numbers for your name.");
  if (!validPin(pin)) throw new Problem("Your PIN must be 4 to 8 digits.");
  const escaped = name.replace(/[\\%_]/g, "\\$&");
  let player = must(await db.from("matchday_players").select("id,name,pin_salt,pin_hash").ilike("name", escaped).maybeSingle());
  if (player) {
    if (!must(await db.rpc("matchday_try_pin", { p_player: player.id }))) throw new Problem("Too many wrong PINs. Try again in 15 minutes.", 429);
    if (await hashPin(pin, player.pin_salt) !== player.pin_hash) throw new Problem("That name is taken and the PIN doesn't match.", 403);
    must(await db.from("matchday_players").update({ failed_tries: 0, locked_until: null }).eq("id", player.id));
  } else {
    const { count, error } = await db.from("matchday_players").select("id", { count: "exact", head: true });
    if (error) throw error;
    if ((count ?? 0) >= MAX_PLAYERS) throw new Problem("The game is full.", 403);
    const pin_salt = random();
    const made = await db.from("matchday_players").insert({ name, pin_salt, pin_hash: await hashPin(pin, pin_salt) }).select("id,name").single();
    if (made.error?.code === "23505") throw new Problem("That name was just taken. Try another.", 409);
    player = must(made);
  }
  const token = random();
  must(await db.from("matchday_sessions").insert({ token_hash: await sha(token), player_id: player.id }));
  return { token, name: player.name };
}

async function whoIs(token: unknown) {
  if (typeof token !== "string" || !/^[0-9a-f]{48}$/.test(token)) throw new Problem("Please join first.", 401);
  const s = must(await db.from("matchday_sessions").select("player_id").eq("token_hash", await sha(token)).maybeSingle());
  if (!s) throw new Problem("Please join again.", 401);
  return s.player_id as string;
}

async function state(me: string, league: string, wanted: unknown) {
  await refresh(league);
  const from = new Date(Math.max(+new Date(seasonStart()), +new Date(GAME_START) - 7 * 864e5)).toISOString();
  const matches = must(await db.from("matchday_matches").select("*").eq("league", league).gte("kickoff", from).limit(1000));
  const all = toRounds(matches).filter((r) => +new Date(r.matches.at(-1)!.kickoff) >= +new Date(GAME_START));
  const current = currentRound(all);
  const rounds = all.slice(0, current + 3); // the current round and the next two
  const asked = rounds.findIndex((r) => String(r.number) === String(wanted));
  const index = asked >= 0 ? asked : current;
  const round = rounds[index];
  const ids = round?.matches.map((m: { id: string }) => m.id) ?? [];
  const [picks, table] = await Promise.all([
    ids.length ? db.from("matchday_picks").select("player_id,match_id,pick").in("match_id", ids).then(must) : [],
    db.rpc("matchday_table", { p_league: league, p_round: ids, p_since: seasonStart() }).then(must),
  ]);
  const names = new Map(table.map((t: { player_id: string; name: string }) => [t.player_id, t.name]));
  return {
    league, round: round?.number ?? null,
    previous: rounds[index - 1]?.number ?? null, next: rounds[index + 1]?.number ?? null,
    // deno-lint-ignore no-explicit-any
    matches: (round?.matches ?? []).map((m: any) => {
      const locked = isLocked(m), here = picks.filter((p: { match_id: string }) => p.match_id === m.id);
      return {
        id: m.id, kickoff: m.kickoff, locksAt: m.locks_at, timeTbc: m.time_tbc, state: m.state, label: m.label, home: m.home, away: m.away,
        result: m.result, locked,
        mine: here.find((p: { player_id: string }) => p.player_id === me)?.pick ?? null,
        // Friends' picks stay secret until the match locks.
        others: locked ? here.filter((p: { player_id: string }) => p.player_id !== me).map((p: { player_id: string; pick: string }) => ({ name: names.get(p.player_id), pick: p.pick })) : [],
      };
    }),
    // deno-lint-ignore no-explicit-any
    table: table.map((t: any) => ({ name: t.name, me: t.player_id === me, round: t.round_points, league: t.league_points, total: t.total_points, picks: t.round_picks })),
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin", "Content-Type": "application/json", "Cache-Control": "no-store",
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const text = await req.text();
    if (text.length > 2000) throw new Problem("Too long");
    let body;
    try { body = JSON.parse(text); } catch { throw new Problem("Bad request"); }
    if (!body || typeof body !== "object") throw new Problem("Bad request");
    if (body.action === "join") return reply(await join(body));
    const me = await whoIs(body.token);
    if (body.action === "leave") {
      must(await db.from("matchday_sessions").delete().eq("token_hash", await sha(body.token)));
      return reply({ ok: true });
    }
    if (!LEAGUES.includes(body.league)) throw new Problem("Unknown league");
    if (body.action === "state") return reply(await state(me, body.league, body.round));
    if (body.action === "pick") {
      if (typeof body.match !== "string" || !["1", "X", "2"].includes(body.pick)) throw new Problem("Bad pick");
      await refresh(body.league);
      if (!must(await db.rpc("matchday_save_pick", { p_player: me, p_match: body.match, p_pick: body.pick }))) throw new Problem("Picks for this match are locked.", 409);
      return reply({ ok: true });
    }
    throw new Problem("Unknown action");
  } catch (err) {
    if (err instanceof Problem) return reply({ error: err.message }, err.status);
    console.error(err);
    return reply({ error: "Something went wrong. Try again." }, 500);
  }
});
