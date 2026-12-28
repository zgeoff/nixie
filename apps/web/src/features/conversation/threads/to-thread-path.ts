export function toThreadPath(threadID: string): string {
  return `/threads/${encodeURIComponent(threadID)}`;
}
