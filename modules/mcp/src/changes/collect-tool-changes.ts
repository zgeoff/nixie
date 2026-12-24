import { buildCanonicalJSON } from '../tools/build-canonical-json.ts';
import type { Listing } from '../types.ts';

export interface ToolChanges {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly gone: readonly string[];
}

// How the tools that nixie offers differ between two listings of one server, by the names the server
// gives them.
export function collectToolChanges(
  before: Pick<Listing, 'tools'>,
  after: Pick<Listing, 'tools'>,
): ToolChanges {
  const old = new Map(before.tools.map((tool) => [tool.name, buildCanonicalJSON({ ...tool })]));
  const now = new Map(after.tools.map((tool) => [tool.name, buildCanonicalJSON({ ...tool })]));

  return {
    added: [...now.keys()].filter((name) => !old.has(name)),
    changed: [...now].flatMap(([name, form]) =>
      old.has(name) && old.get(name) !== form ? [name] : [],
    ),
    gone: [...old.keys()].filter((name) => !now.has(name)),
  };
}
