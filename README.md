# Matchday

Live football scores, tables, lineups and stats for ten competitions, with FPL (Fantasy Premier League) points beside every Premier League player.

**Competitions:** Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Belgian Pro League, Danish Superliga, Champions League, Europa League, Conference League.

## Run it locally
```bash
npm start
```
Then open http://localhost:4173. There is nothing to install.

Run the tests with `npm test`.

## How it works
| Part | What it does |
|---|---|
| `js/app.js` | Pages, navigation and automatic refreshing |
| `js/espn.js` | The only file that talks to the scores feed |
| `js/fpl.js`, `js/matching.js` | Loads FPL points and pairs them with players in the lineups |
| `js/predict.js` | The 1X2 prediction game page |
| `js/ui.js` | Small helpers shared by the pages |
| `js/store.js` | Favourites and the remembered passcode, saved on each device |
| `js/config.js` | Competitions, refresh times, passcode |
| `supabase/functions/matchday-fpl/` | Small online relay. FPL doesn't let other websites read its data directly |
| `supabase/functions/matchday-predict/` | The prediction game: sign-in, picks, locking and points |
| `supabase/migrations/` | The game's database tables |
| `dev-server.mjs` | Runs the site and the same relay on your computer |

Scores refresh every 30 seconds during live matches and every 5 minutes otherwise. FPL points refresh every minute.

## Prediction game
Friends join with a name and PIN, then pick 1, X or 2 for each Premier League and Danish Superliga round. A correct pick is one point. Picks lock at kick-off, and friends' picks stay hidden until then. If Danish kick-off times aren't confirmed, the whole round locks on Friday at 12:00 UTC.

Match times and results come from FPL and TheSportsDB on the server, never from the browser, so nobody can cheat. The database is shared with other games; every Matchday table starts with `matchday_`. Running the site locally uses the same online game.

## Good to know
- Scores come from ESPN's **unofficial** feed. It is free but could change without warning. If so, only `js/espn.js` needs replacing.
- The passcode keeps casual visitors out. It is **not real security**, so never put anything private in this app.

## Change the passcode
Use lowercase letters. This prints the code's fingerprint; paste it into `PASSCODE_HASH` in `js/config.js`:
```bash
printf 'yourcode' | shasum -a 256
```
