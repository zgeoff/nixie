// The number a scan or a whole-entry read carries as its cursor, or null for the cursor of a search.
export function parseScanCursor(after: string): number | null {
  return /^[0-9]{1,15}$/u.test(after) ? Number(after) : null;
}
