import type { NixieCapabilities } from '../build-nixie-capabilities.ts';

// The table without the rows that the test takes out, whichever way a caller reads it.
export function keepRows(
  table: NixieCapabilities,
  isKept: (name: string) => boolean,
): NixieCapabilities {
  return {
    ...table,
    rows: table.rows.filter((name) => isKept(name)),
    for: (caller) =>
      table.for(caller).filter((reached) => typeof reached !== 'string' || isKept(reached)),
    forKind: (kind) => table.forKind(kind).filter((name) => isKept(name)),
  };
}
