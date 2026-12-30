# Matchday: notes for Claude

- Plain HTML, CSS and JavaScript modules. No build step and no dependencies; keep it that way.
- Hosting plan: GitHub Pages (public repo) plus one Supabase Edge Function (`fpl`). Nothing secret belongs in this repo.
- All ESPN-specific code stays in `js/espn.js`. The rest of the app uses the shapes it returns.
- `gameweek.js` is shared by the Edge Function (Deno) and `dev-server.mjs` (Node): only use features both have.
- Escape every value from a feed with `esc()` before putting it in HTML.
- ESPN rejects date ranges across months. Use `dates=YYYYMMDD` or `dates=YYYYMM`.
- FPL covers the Premier League only.
- Not in version 1 by choice: logins, notifications when closed, personal FPL teams, mini-leagues, domestic cups.
- Ask before pushing, deploying or publishing.
