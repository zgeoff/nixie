// The export of the whole log, which only the host's command reaches. v1's export command took the
// same name.
export const LOG_EXPORT = 'log.export';

// Each v2 operation that nixie asks before though a v1 rule allowed it, with the reason the report
// gives. No imported allow lets one through: the import leaves it out, or keeps the allow's own
// exception for it. An ask or a deny keeps it.
export const ASKED_OPERATIONS: ReadonlyMap<string, string> = new Map([
  ['notebook.forget', 'nixie asks before it erases a note, whatever v1 allowed'],
]);
