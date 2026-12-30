import type { NixieReach } from '../loop/build-nixie-assistant.ts';
import type { NixieTables } from './build-nixie-tables.ts';

// What each caller reaches, read from the tables when the assistant asks.
export function makeNixieReach(getTables: () => NixieTables): NixieReach {
  return {
    forKind: (kind) => getTables().capabilities.forKind(kind),
    isKindNamed: (kind) => getTables().capabilities.callers.includes(kind),
    listFeatures: () => getTables().features,
  };
}
