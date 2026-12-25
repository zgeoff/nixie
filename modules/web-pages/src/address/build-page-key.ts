// The form of a URL under which a stored page is kept and found: as the parser prints it, with no
// fragment.
export function buildPageKey(url: string): string {
  const parsed = new URL(url);

  parsed.hash = '';

  return parsed.href;
}
