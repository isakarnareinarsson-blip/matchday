// Runs Matchday on this computer, including a local copy of the FPL relay.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { getGameweek, parseGameweek } from "./supabase/functions/matchday-fpl/gameweek.js";

const ROOT = import.meta.dirname, PORT = 4173;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

createServer(async (req, res) => {
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
    res.end(body);
  };
  const url = URL.parse(req.url, "http://localhost");
  if (!url) return send(400, "Bad request", "text/plain");
  if (url.pathname === "/api/fpl") {
    const gw = parseGameweek(url.searchParams.get("gw"));
    if (gw === undefined) return send(400, '{"error":"gw must be 1-38"}');
    try { return send(200, JSON.stringify(await getGameweek(gw))); }
    catch (err) { console.error(err); return send(502, '{"error":"FPL is unavailable"}'); }
  }
  try {
    const file = resolve(ROOT, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(ROOT + sep) || !TYPES[extname(file)]) return send(404, "Not found", "text/plain");
    send(200, await readFile(file), TYPES[extname(file)]);
  } catch { send(404, "Not found", "text/plain"); }
}).listen(PORT, "127.0.0.1", () => console.log(`Matchday is running at http://localhost:${PORT}`));
