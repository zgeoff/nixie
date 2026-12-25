// Whether a place of the kind is a site, which nixie reaches by a request to it.
export function isSiteKind(kind: string): boolean {
  return kind === 'host' || kind === 'origin';
}
