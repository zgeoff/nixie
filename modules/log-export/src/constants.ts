import type { ExportColumn } from './types.ts';

export const EXPORT_TABLE = 'events';

export const EXPORT_COLUMNS = [
  { name: 'seq', type: 'integer' },
  { name: 'event_id', type: 'text' },
  { name: 'at', type: 'text' },
  { name: 'kind', type: 'text' },
  { name: 'origin', type: 'text' },
  { name: 'actor_id', type: 'text' },
  { name: 'subject_type', type: 'text' },
  { name: 'subject_id', type: 'text' },
  { name: 'short_id', type: 'text' },
  { name: 'references', type: 'text' },
  { name: 'clear', type: 'text' },
  { name: 'attachments', type: 'text' },
  { name: 'payload', type: 'text' },
  { name: 'payload_status', type: 'text' },
  { name: 'erased_at', type: 'text' },
  { name: 'erased_by', type: 'text' },
] as const satisfies readonly ExportColumn[];

// The store has one connection, so each page is one short transaction that other work waits for.
export const PAGE_SIZE = 500;
