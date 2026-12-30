export const LEAGUES = [
  { id: "eng.1", name: "Premier League", country: "England", code: "ENG" },
  { id: "uefa.champions", name: "Champions League", country: "Europe", code: "UCL" },
  { id: "uefa.europa", name: "Europa League", country: "Europe", code: "UEL" },
  { id: "uefa.europa.conf", name: "Conference League", country: "Europe", code: "UECL" },
  { id: "esp.1", name: "La Liga", country: "Spain", code: "ESP" },
  { id: "ita.1", name: "Serie A", country: "Italy", code: "ITA" },
  { id: "ger.1", name: "Bundesliga", country: "Germany", code: "GER" },
  { id: "fra.1", name: "Ligue 1", country: "France", code: "FRA" },
  { id: "bel.1", name: "Belgian Pro League", country: "Belgium", code: "BEL" },
  { id: "den.1", name: "Danish Superliga", country: "Denmark", code: "DEN" },
];
export const FPL_LEAGUE = "eng.1";

export const LIVE_REFRESH = 30e3;
export const IDLE_REFRESH = 5 * 60e3;
export const FPL_REFRESH = 60e3;

const FUNCTIONS = "https://jyyzhvyblfpovyxzsqgi.supabase.co/functions/v1/";
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
export const FPL_URL = isLocal ? "/api/fpl" : `${FUNCTIONS}matchday-fpl`;
export const PREDICT_URL = `${FUNCTIONS}matchday-predict`;
export const PREDICT_LEAGUES = ["eng.1", "den.1"];

// Fingerprint (SHA-256) of the shared passcode. See README to change it.
// This keeps casual visitors out; it is not real security.
export const PASSCODE_HASH = "cedeac05084fb9a7d748a69744735650d95edec3a6a95cc5449f99f1aa47bfeb";
