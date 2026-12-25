import { isValidPath } from '../project/is-valid-path.ts';

export interface FramePath {
  readonly ticket: string;

  // null for the ticket alone
  readonly path: string | null;
}

// Decodes an address once. The path that it gives is the one that was checked, and nothing decodes it
// again.
export function parseFramePath(address: string): FramePath | null {
  const [ticket = '', ...rest] = address.split('/');

  if (ticket === '') {
    return null;
  }

  if (rest.join('/') === '') {
    return { ticket, path: null };
  }

  const parts = rest.map((part) => parsePart(part));
  const isWhole = parts.every((part) => part !== null && !part.includes('/'));
  const path = parts.join('/');

  return isWhole && isValidPath(path) ? { ticket, path } : null;
}

function parsePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}
