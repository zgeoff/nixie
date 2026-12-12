export interface ProxyCookies {
  // the request with its Cookie header taken out
  readonly rest: string;

  // the Cookie header lines, or null when the request has none
  readonly cookies: string | null;
}

const cookiePattern = /^cookie:/iu;

// Splits the Cookie header out of the proxy's text for a browser request: headers, a blank line, the
// body. A body line stays in the rest. Only Chromium uses this proxy, and it never puts a line
// break inside a header.
export function parseProxyCookies(text: string): ProxyCookies {
  const lines = text.split('\n');
  const headEnd = lines.indexOf('');
  const head = headEnd === -1 ? lines : lines.slice(0, headEnd);
  const tail = headEnd === -1 ? [] : lines.slice(headEnd);
  const cookies = head.filter((line) => cookiePattern.test(line));
  const kept = head.filter((line) => !cookiePattern.test(line));

  return {
    rest: [...kept, ...tail].join('\n'),
    cookies: cookies.length === 0 ? null : cookies.join('\n'),
  };
}
