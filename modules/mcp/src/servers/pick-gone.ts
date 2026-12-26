import { NAMELESS_TOOL } from '../constants.ts';
import type { ConnectedServer, Listing } from '../types.ts';

// So a server that keeps renaming its tools can't fill the list.
const MAX_GONE = 50;

// The tools that the server listed once and lists no more, the longest gone first. One that nixie could
// not offer counts too.
export function pickGone(
  before: Pick<ConnectedServer, 'gone' | 'listing'>,
  listing: Listing,
): readonly string[] {
  const listed = new Set(collectNames(listing));
  const known = new Set([...before.gone, ...collectNames(before.listing)]);

  return [...known].filter((name) => !listed.has(name)).slice(-MAX_GONE);
}

function collectNames(listing: Listing | null): readonly string[] {
  return [...(listing?.tools ?? []), ...(listing?.leftOut ?? [])]
    .map((tool) => tool.name)
    .filter((name) => name !== NAMELESS_TOOL);
}
