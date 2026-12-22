// Each v2 operation that nixie asks before though a v1 rule allowed it, with the reason the report
// gives. The import leaves these out of every allow, and an ask or a deny keeps them.
export const ASKED_OPERATIONS: ReadonlyMap<string, string> = new Map([
  ['notebook.forget', 'nixie asks before it erases a note, whatever v1 allowed'],
]);
