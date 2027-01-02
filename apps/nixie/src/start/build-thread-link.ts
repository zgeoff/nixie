// The page of a thread in the web app.
export function buildThreadLink(threadID: string): string {
  return `/threads/${encodeURIComponent(threadID)}`;
}
