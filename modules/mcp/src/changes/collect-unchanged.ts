import { buildCanonicalJSON } from '../tools/build-canonical-json.ts';
import type { ConnectedServer, Listing } from '../types.ts';

export interface UnchangedTool {
  readonly name: string;

  // The place in the log of the first listing that held the tool as it is.
  readonly seq: number;
}

// The tools of a new listing that the server's last one held the same.
export function collectUnchanged(
  before: Pick<ConnectedServer, 'listing' | 'toolSeqs'>,
  listing: Pick<Listing, 'tools'>,
): readonly UnchangedTool[] {
  const old = new Map(
    (before.listing?.tools ?? []).map((tool) => [tool.name, buildCanonicalJSON({ ...tool })]),
  );

  return listing.tools.flatMap((tool) => {
    const seq = before.toolSeqs.get(tool.name);

    return seq !== undefined && old.get(tool.name) === buildCanonicalJSON({ ...tool })
      ? [{ name: tool.name, seq }]
      : [];
  });
}
