// The way out through a preview host's credential broker. Only the preview's own program takes it, for
// the model requests that it sends on, so nixie reaches the internet as any installation does.
const BROKER_VARIABLES = new Set(['HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS']);

export function collectNixieEnv(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !BROKER_VARIABLES.has(name)));
}
