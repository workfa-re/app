export const APP_ORIGIN = "https://my.jobbridge.app";
const legacy = "https://app.workfa.re";
const alias = "https://app.jobbridge.app";

export function isLegacyAppHost(host: string | null) {
  return host !== null && /^(?:app\.workfa\.re|app\.jobbridge\.app)(?::443)?$/i.test(host);
}

// Outgoing links must be independent of the requesting browser. Keep previews,
// local demos and other deployments on their explicitly configured origin.
export function canonicalAppOrigin(origin: string) {
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return base === legacy || base === alias || base === APP_ORIGIN ? APP_ORIGIN : origin;
}

// Only same-origin request checks and in-progress auth exchanges may need the
// old origin. Never derive a destination from arbitrary forwarding headers.
export function appOriginForHost(configured: string, host: string | null) {
  if (canonicalAppOrigin(configured) !== APP_ORIGIN) return configured;
  if (host === "app.workfa.re") return legacy;
  if (host === "my.jobbridge.app") return APP_ORIGIN;
  return configured;
}
