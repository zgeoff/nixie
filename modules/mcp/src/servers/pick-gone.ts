import type { ConnectedServer, Listing } from '../types.ts';

// So a server that keeps renaming its tools can't fill the list.
const MAX_GONE = 50;

// The tools that the server listed once and lists no more, the longest gone first.
export function pickGone(
  before: Pick<ConnectedServer, 'gone' | 'listing'>,
  listing: Listing,
): readonly string[] {
  const listed = new Set([...listing.tools, ...listing.leftOut].map((tool) => tool.name));

  const known = new Set([
    ...before.gone,
    ...(before.listing?.tools ?? []).map((tool) => tool.name),
  ]);

  return [...known].filter((name) => !listed.has(name)).slice(-MAX_GONE);
}
