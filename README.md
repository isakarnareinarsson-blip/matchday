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
| `js/store.js` | Favourites and the remembered passcode, saved on each device |
| `js/config.js` | Competitions, refresh times, passcode |
| `supabase/functions/fpl/` | Small online relay. FPL doesn't let other websites read its data directly |
| `dev-server.mjs` | Runs the site and the same relay on your computer |

Scores refresh every 30 seconds during live matches and every 5 minutes otherwise. FPL points refresh every minute.

## Good to know
- Scores come from ESPN's **unofficial** feed. It is free but could change without warning. If so, only `js/espn.js` needs replacing.
- The passcode keeps casual visitors out. It is **not real security**, so never put anything private in this app.

## Change the passcode
Use lowercase letters. This prints the code's fingerprint; paste it into `PASSCODE_HASH` in `js/config.js`:
```bash
printf 'yourcode' | shasum -a 256
```
