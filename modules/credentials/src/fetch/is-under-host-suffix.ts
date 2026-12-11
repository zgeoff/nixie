// An https URL whose host ends in one of the suffixes. Each suffix starts with a dot, so a host
// matches only on a whole label, and the bare host after the dot never matches.
export function isUnderHostSuffix(url: URL, hostSuffixes: readonly string[]): boolean {
  if (url.protocol !== 'https:') {
    return false;
  }

  const host = url.hostname.toLowerCase();

  return hostSuffixes.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}
