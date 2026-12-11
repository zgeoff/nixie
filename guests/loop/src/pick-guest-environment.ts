// The guest's own variable. The provider package reads the whole start-up environment from
// /proc/self/environ when process.env is empty, so the guest always keeps one variable.
const guestMarker = { name: 'NIXIE_LOOP_GUEST', value: '1' };

// What the runtime needs to reach a model API: the path, the home folder, the proxy and the
// trusted certificates. Any other variable could point the SDKs at another host, add headers to a
// request, or turn on logging that prints a request.
const keptNames = [
  'PATH',
  'HOME',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_USE_ENV_PROXY',
  'SSL_CERT_FILE',
  'NODE_EXTRA_CA_CERTS',
];

// Picks the variables the guest keeps from the environment it started with.
export function pickGuestEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const kept: Record<string, string> = { [guestMarker.name]: guestMarker.value };

  for (const name of keptNames) {
    const value = env[name];

    if (value !== undefined) {
      kept[name] = value;
    }
  }

  return kept;
}
