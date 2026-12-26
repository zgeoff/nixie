// A source's address in the one form that nixie stores, scans, rules on and requests, or null for one
// that a widget can't read. It carries no sign-in, and no fragment, which a server never sees.
export function parseSourceURL(text: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null;

  return url?.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hash !== ''
    ? null
    : url.href;
}
