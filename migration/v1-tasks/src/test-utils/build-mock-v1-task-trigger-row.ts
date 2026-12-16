import type { V1TaskTriggerRow } from '../types';

// An armed daily schedule of the digest definition that never fired, with the given fields in place.
export function buildMockV1TaskTriggerRow(
  fields: Partial<V1TaskTriggerRow> = {},
): V1TaskTriggerRow {
  return {
    definition_id: 'digest',
    definition_hash: 'h1',
    trigger: '{"schedule":{"every":"day","at":"07:30","zone":"UTC","catchUp":"once"}}',
    after: 0,
    hold_slot: null,
    ...fields,
  };
}
