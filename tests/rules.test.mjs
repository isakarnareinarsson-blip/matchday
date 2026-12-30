import test from "node:test";
import assert from "node:assert/strict";
import { fromFpl, fromSportsDb, fridayNoon, toRounds, currentRound, isLocked, seasonStart, validName, validPin } from "../supabase/functions/matchday-predict/rules.js";

const teams = new Map([[1, { name: "Arsenal", code: 3 }], [2, { name: "Leeds", code: 2 }]]);
const fpl = (x) => fromFpl({ code: 9, gw: 19, kickoff: "2027-01-01T20:00:00Z", home: 1, away: 2, homeScore: null, awayScore: null, minutes: 0, over: false, timeTbc: false, ...x }, teams);
const dk = (id, at, x) => ({ idEvent: id, intRound: "18", strTimestamp: at, strStatus: "NS", strHomeTeam: "A", strAwayTeam: "B", idHomeTeam: "1", idAwayTeam: "2", ...x });

test("Premier League results become 1, X or 2 only when finished", () => {
  const score = (h, a) => ({ started: true, homeScore: h, awayScore: a });
  assert.equal(fpl({}).state, "upcoming");
  assert.equal(fpl(score(1, 0)).result, null);
  assert.equal(fpl({ ...score(2, 1), over: true }).result, "1");
  assert.equal(fpl({ ...score(1, 1), over: true }).result, "X");
  assert.equal(fpl({ ...score(0, 1), over: true }).result, "2");
});
test("Danish rounds with placeholder times lock on Friday, confirmed ones at kick-off", () => {
  const [a] = fromSportsDb([dk("1", "2027-02-21T17:00:00"), dk("2", "2027-02-21T17:00:00")]);
  assert.equal(a.locks_at, "2027-02-19T12:00:00.000Z");
  assert.equal(a.time_tbc, true);
  const [b] = fromSportsDb([dk("1", "2027-02-19T18:00:00"), dk("2", "2027-02-21T13:00:00")]);
  assert.equal(b.locks_at, b.kickoff);
});
test("Danish results and postponements", () => {
  const [a, b] = fromSportsDb([dk("1", "2026-09-04T17:00:00", { strStatus: "FT", intHomeScore: "0", intAwayScore: "2" }), dk("2", "2026-09-05T17:00:00", { strPostponed: "yes" })]);
  assert.equal(a.result, "2");
  assert.equal(b.state, "off");
  assert.equal(b.result, null);
});
test("the Friday lock is always before the match", () => {
  assert.equal(fridayNoon(new Date("2027-02-19T18:00Z")).toISOString(), "2027-02-19T12:00:00.000Z");
  assert.equal(fridayNoon(new Date("2027-02-19T11:00Z")).toISOString(), "2027-02-12T12:00:00.000Z");
});
test("rounds, current round and locking", () => {
  const m = (id, round, kickoff, state) => ({ id, round, kickoff, locks_at: kickoff, state });
  const rounds = toRounds([m("b", 19, "2027-01-04T19:00Z", "upcoming"), m("a", 18, "2027-01-01T15:00Z", "finished")]);
  assert.deepEqual(rounds.map((r) => r.number), [18, 19]);
  assert.equal(currentRound(rounds, +new Date("2027-01-03T00:00Z")), 1);
  assert.equal(currentRound([]), -1);
  const game = rounds[1].matches[0], at = +new Date(game.kickoff);
  assert.equal(isLocked(game, at - 1), false);
  assert.equal(isLocked(game, at), true);
});
test("season, names and PINs", () => {
  assert.equal(seasonStart(new Date("2027-01-01")), "2026-07-01T00:00:00Z");
  assert.equal(seasonStart(new Date("2027-08-01")), "2027-07-01T00:00:00Z");
  assert.ok(validName("Søren Å.") && !validName("<b>x</b>") && !validName("a"));
  assert.ok(validPin("0412") && !validPin("123") && !validPin("12ab"));
});
