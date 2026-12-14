const app = "https://my.jobbridge.app";
const legacy = "https://app.workfa.re";

// Only production has a second public hostname. Never derive an origin from an
// arbitrary Host or X-Forwarded-Host, including on previews and local installs.
export function appOriginForHost(configured: string, host: string | null) {
  if (configured !== app && configured !== legacy) return configured;
  if (host === "my.jobbridge.app") return app;
  if (host === "app.workfa.re") return legacy;
  return configured;
}
