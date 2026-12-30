import test from "node:test";
import assert from "node:assert/strict";
import { words, findFixture, matchPlayers } from "../js/matching.js";
import { parseGameweek } from "../supabase/functions/matchday-fpl/gameweek.js";

const fixture = { id: 7, gw: 3, home: 1, away: 2 };
const player = (id, name, full, team, fx = 7) => ({ id, name, full, team, games: [{ fixture: fx, points: 2, why: [] }] });
const match = { home: { abbr: "MNC" }, away: { abbr: "LIV" } };

test("accents and special letters are ignored", () => {
  assert.deepEqual(words("Martin Ødegaard"), ["martin", "odegaard"]);
  assert.deepEqual(words("Enzo Le Fée"), ["enzo", "le", "fee"]);
});
test("clubs with different abbreviations are paired", () => {
  const fpl = { teams: [{ id: 1, short: "MCI" }, { id: 2, short: "LIV" }], fixtures: [{ ...fixture, home: 2, away: 1 }, fixture] };
  assert.equal(findFixture(match, fpl), fixture);
  assert.equal(findFixture({ home: { abbr: "XXX" }, away: { abbr: "LIV" } }, fpl), null);
});
test("players are paired within their own team and match", () => {
  const fpl = { players: [
    player(10, "Gabriel", "Gabriel dos Santos Magalhães", 1), player(11, "G.Jesus", "Gabriel Fernando de Jesus", 1),
    player(12, "Gabriel", "Gabriel Other", 2), player(13, "Saka", "Bukayo Saka", 1, 99)] };
  const lineups = { home: { players: [{ id: "a", name: "Gabriel Jesus" }, { id: "b", name: "Gabriel Magalhães" }, { id: "c", name: "Bukayo Saka" }] } };
  const result = matchPlayers(match, lineups, fpl, fixture);
  assert.equal(result.get("a").id, 11);
  assert.equal(result.get("b").id, 10);
  assert.equal(result.has("c"), false);
});
test("gameweek input is checked", () => {
  assert.equal(parseGameweek("18"), 18);
  assert.equal(parseGameweek(""), null);
  for (const bad of ["0", "39", "x", "../1"]) assert.equal(parseGameweek(bad), undefined);
});
