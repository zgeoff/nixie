import type { NixieReach } from '../loop/build-nixie-assistant.ts';
import type { NixieTables } from './build-nixie-tables.ts';
import { TASKS_FEATURE } from './constants.ts';

// What each caller reaches, read from the tables when the assistant asks.
export function makeNixieReach(getTables: () => NixieTables): NixieReach {
  return {
    forKind: (kind) => getTables().capabilities.forKind(kind),
    isKindNamed: (kind) => getTables().capabilities.callers.includes(kind),
    listGrantable: () => getTables().grantable.forKind(TASKS_FEATURE),
    listFeatures: () => getTables().features,
  };
}
