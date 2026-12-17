// The v1 tables the general importer accounts for itself. Every other non-empty table is claimed by
// a feature importer, or the catalog gives it a class.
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
] as const;
