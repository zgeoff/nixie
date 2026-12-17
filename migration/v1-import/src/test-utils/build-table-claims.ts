import type { TableClaims } from '../source/collect-source-refusals.ts';
import { v1Tables } from '../source/v1-tables.ts';

// The general importer's claim on the two record tables, with v1's own table catalog.
export function buildTableClaims(): TableClaims {
  return {
    importers: new Map([['history', ['records', 'record_attachments']]]),
    catalog: v1Tables,
  };
}
