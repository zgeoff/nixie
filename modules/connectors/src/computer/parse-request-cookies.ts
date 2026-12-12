export interface RequestCookies {
  // the request with its Cookie header taken out
  readonly rest: string;

  // the Cookie header lines, or the empty string when the request has none
  readonly cookies: string;
}

const cookiePattern = /^cookie:/iu;

// Splits the Cookie header out of a request the guest sends as its request line, its headers one
// per line, a blank line, then its body. A body line that starts like a Cookie header stays in the
// rest.
export function parseRequestCookies(text: string): RequestCookies {
  const lines = text.split('\n');
  const headEnd = lines.indexOf('');
  const head = headEnd === -1 ? lines : lines.slice(0, headEnd);
  const tail = headEnd === -1 ? [] : lines.slice(headEnd);
  const cookies = head.filter((line, index) => index > 0 && cookiePattern.test(line));
  const kept = head.filter((line, index) => index === 0 || !cookiePattern.test(line));

  return { rest: [...kept, ...tail].join('\n'), cookies: cookies.join('\n') };
}
