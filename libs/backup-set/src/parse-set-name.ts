// The number of the set that a folder's name gives, or null for any other name in the shared folder.
export function parseSetName(name: string): number | null {
  return /^\d{12}$/u.test(name) ? Number(name) : null;
}
