// The export of the whole log, which only the host's command reaches. v1's export command took the
// same name.
export const LOG_EXPORT = 'log.export';

// What the import ends the note of a rule with when v1 recorded nobody who put it in force.
export const UNKNOWN_AUTHORITY_NOTE =
  'Imported from v1, which recorded no authority for this rule; nobody approved it in this install.';

// The two deny rules v1 kept your blocked places in. The places importer brings each place in, and
// one base rule denies them all, so neither rule converts.
export const PLACE_BLOCK_RULE_IDS: ReadonlySet<string> = new Set([
  'place-blocked',
  'place-blocked-personal',
]);

// Each v2 operation that nixie asks before though a v1 rule allowed it, with the reason the report
// gives. No imported allow lets one through: the import leaves it out, or keeps the allow's own
// exception for it. An ask or a deny keeps it.
export const ASKED_OPERATIONS: ReadonlyMap<string, string> = new Map([
  ['notebook.forget', 'nixie asks before it erases a note, whatever v1 allowed'],
]);
