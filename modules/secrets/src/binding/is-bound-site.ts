import type { Binding } from '../types.ts';

// Whether a request to the address may carry the secret. A suffix starts with a dot, so a host fits
// only on a whole label, only over https on the usual port, and the bare host after the dot never
// fits.
export function isBoundSite(
  binding: Pick<Binding, 'origins' | 'hostSuffixes'>,
  url: Pick<URL, 'origin' | 'protocol' | 'hostname' | 'port'>,
): boolean {
  if (binding.origins.includes(url.origin)) {
    return true;
  }

  const host = url.hostname.toLowerCase();

  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    (binding.hostSuffixes ?? []).some(
      (suffix) => host.endsWith(suffix) && host.length > suffix.length,
    )
  );
}
