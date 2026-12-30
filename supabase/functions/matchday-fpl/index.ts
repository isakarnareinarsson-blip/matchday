// Online relay: browsers may not read FPL directly, so this fetches it for them.
// It only serves public FPL data and holds no secrets.
import { getGameweek, parseGameweek } from "./gameweek.js";

const ALLOWED = [
  "https://isakarnareinarsson-blip.github.io",
  "http://localhost:4173",
];

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "apikey, authorization, content-type",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "GET") return new Response('{"error":"GET only"}', { status: 405, headers });

  const gw = parseGameweek(new URL(req.url).searchParams.get("gw"));
  if (gw === undefined) return new Response('{"error":"gw must be 1-38"}', { status: 400, headers });
  try {
    return new Response(JSON.stringify(await getGameweek(gw)), {
      headers: { ...headers, "Cache-Control": "public, max-age=45" },
    });
  } catch (err) {
    console.error(err);
    return new Response('{"error":"FPL is unavailable"}', { status: 502, headers });
  }
});
