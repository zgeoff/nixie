// A version is a hash of 64 characters, so a page shows its first 12, as a commit does.
export function formatVersion(version: string): string {
  return version.slice(0, 12);
}
