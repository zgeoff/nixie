import { readFileSync } from 'node:fs';

export type OwnerTokenRead =
  | { readonly kind: 'read'; readonly token: string }
  | { readonly kind: 'refused'; readonly detail: string };

const MIN_TOKEN_LENGTH = 32;

// Reads the owner's bearer token from the operator's file, once at start. One trailing newline is
// dropped, so a token written with echo works.
export function readOwnerToken(path: string): OwnerTokenRead {
  const text = readText(path);

  if (text === null) {
    return { kind: 'refused', detail: `no owner token file at ${path}` };
  }

  const token = text.replace(/\r?\n$/u, '');

  if (token.length < MIN_TOKEN_LENGTH || /\s/u.test(token)) {
    return {
      kind: 'refused',
      detail: `the owner token in ${path} must be one line of at least ${String(MIN_TOKEN_LENGTH)} characters with no spaces`,
    };
  }

  return { kind: 'read', token };
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
