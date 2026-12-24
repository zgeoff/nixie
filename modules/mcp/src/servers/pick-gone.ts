import type { ConnectedServer, Listing } from '../types.ts';

// Each tool that the server listed once and lists no more, the longest gone first.
export function pickGone(
  before: Pick<ConnectedServer, 'gone' | 'listing'>,
  listing: Listing,
): readonly string[] {
  const listed = new Set([...listing.tools, ...listing.leftOut].map((tool) => tool.name));

  const known = new Set([
    ...before.gone,
    ...(before.listing?.tools ?? []).map((tool) => tool.name),
  ]);

  return [...known].filter((name) => !listed.has(name));
}
