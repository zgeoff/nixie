import type { V1VersionRow } from '../types.ts';

// A v1 memory_versions row with v1's defaults: the owner wrote it in the conversation, active, with
// no evidence, no end time and no sources. sealed holds the value as the test sealed it.
export function buildV1VersionRow(
  overrides: Partial<V1VersionRow> &
    Pick<V1VersionRow, 'item_id' | 'version' | 'sequence'> & { readonly sealed: string },
): V1VersionRow & { readonly sealed: string } {
  return {
    change: overrides.version === 1 ? 'created' : 'edited',
    state: 'active',
    evidence: null,
    intent_evidence: null,
    origin: 'conversation',
    source: 'owner',
    model: null,
    recorded_at: overrides.sequence * 1000,
    until: null,
    sources: null,
    ...overrides,
  };
}
