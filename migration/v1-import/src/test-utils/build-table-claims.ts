import type { TableClaims } from '../source/collect-source-refusals.ts';

// The general importer's claim on the two record tables, and no exclusions.
export function buildTableClaims(): TableClaims {
  return {
    importers: new Map([['history', ['records', 'record_attachments']]]),
    excluded: new Map(),
  };
}
