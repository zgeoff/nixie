import { openEventLog } from '@heynixie/events';
import { holdsProjection } from '../holds/holds-projection.ts';
import type { AnyFeature, EventLog, KeyRing, Schema } from '../types.ts';
import { collectOperations } from './collect-operations.ts';
import type { OperationTable } from './collect-operations.ts';
import { CORE_SCHEMA } from './core-schema.ts';

export type Host =
  | {
      readonly kind: 'built';
      readonly log: EventLog;
      readonly operations: OperationTable;
      readonly schemas: readonly Schema[];
    }
  | { readonly kind: 'refused'; readonly issue: string };

// What install, start and an import share: the checked operation table, the event log with core's
// and every feature's projections, and every schema in the order they migrate.
export function buildHost(
  features: readonly AnyFeature[],
  keyRing: KeyRing,
  policyNames: readonly string[],
): Host {
  const collected = collectOperations(features, policyNames);

  if (collected.kind === 'refused') {
    return collected;
  }

  const log = openEventLog({
    keyRing,
    projections: [holdsProjection, ...features.flatMap((feature) => feature.projections ?? [])],
  });

  const schemas = [
    CORE_SCHEMA,
    log.schema,
    ...features.flatMap((feature) => (feature.schema === undefined ? [] : [feature.schema])),
  ];

  return { kind: 'built', log, operations: collected.operations, schemas };
}
