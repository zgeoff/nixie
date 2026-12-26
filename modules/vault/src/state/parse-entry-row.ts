import { z } from 'zod';
import type { Entry, EntryRow } from '../types.ts';

const refsSchema = z.array(z.string());

// The sites come in their own order.
export function parseEntryRow(row: EntryRow, sites: readonly { readonly site: string }[]): Entry {
  return {
    entryID: row.entry_id,
    shortID: row.short_id,
    kind: row.kind,
    groupID: row.group_id,
    isAssistantOwned: row.is_assistant_owned === 1,
    isPending: row.is_pending === 1,
    version: row.version,
    refs: refsSchema.parse(JSON.parse(row.refs)),
    nextRef: row.next_ref,
    sites: sites.map((one) => one.site),
  };
}
