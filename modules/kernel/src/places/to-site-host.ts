// The host of a parsed origin, with no scheme or port, as a rule names it.
export function toSiteHost(origin: string): string {
  return new URL(origin).hostname;
}
