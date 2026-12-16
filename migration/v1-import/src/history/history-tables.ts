// The v1 tables the general importer accounts for itself. Every other non-empty table must be
// claimed by a feature importer, or the import refuses.
export const historyTables = [
  // imported, one event per record
  'records',
  'record_attachments',

  // checked: the version must be the supported one
  'schema_version',

  // checked: must be empty, or the import refuses
  'purged_record_keys',
  'nixie_pause',

  // checked: open proposals and unsettled actions refuse; settled ones live on in history
  'proposals',
  'actions',

  // read to explain which keys an erasure removed
  'expired_keys',

  // checked: only the conversation's own task row may exist; it carries no state v2 needs
  'tasks',
] as const;

// Tables v1 derives from its records or uses only for its own running, so their rows carry no
// state that history does not already hold. Each import reports their row counts.
export const excludedTables: ReadonlyMap<string, string> = new Map([
  ['threads', 'an index of record sequences per thread, rebuilt from history'],
  ['projection_changes', 'v1 readers change feed; v2 projections keep their own'],
  ['writer_epoch', 'v1 writer fencing; v2 takes its own writer lock'],
  ['leases', 'v1 worker leases, held only while v1 runs'],
  ['key_marks', 'v1 key checkpoints after erasure; the forgotten keys are gone'],
]);
