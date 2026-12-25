// The place of a regional host that the service named, or null for one that isn't under a suffix that it
// may use, which never gets the token. A suffix starts with a dot, so only a whole label fits.
export function toKeptOrigin(place: string, hostSuffixes: readonly string[]): string | null {
  const url = URL.parse(place);

  const isKept =
    url !== null &&
    url.protocol === 'https:' &&
    url.port === '' &&
    hostSuffixes.some(
      (suffix) => url.hostname.endsWith(suffix) && url.hostname.length > suffix.length,
    );

  return isKept ? url.origin : null;
}
