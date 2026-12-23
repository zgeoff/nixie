// The ledger keeps a version as text. One that is no whole number came from no release, so it equals
// no version and the projection rebuilds.
export function parseRecordedVersion(text: string): number | null {
  return /^\d+$/u.test(text) ? Number(text) : null;
}
