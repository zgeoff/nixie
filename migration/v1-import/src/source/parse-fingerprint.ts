import type { Fingerprint, Refusal } from '../types.ts';

export type ParsedFingerprint =
  | { readonly kind: 'valid'; readonly fingerprint: Fingerprint }
  | { readonly kind: 'invalid'; readonly refusal: Refusal };

const linePattern = /^(?<digest>[0-9a-f]{64}) [ *](?:.*\/)?(?<name>[^/]+)$/u;

// Parses `sha256sum` output that names v1's `nixie.db` and `keys.db` once each. Other files on
// other lines, such as a `-wal`, are refused, so a fingerprint never silently covers less.
export function parseFingerprint(text: string): ParsedFingerprint {
  const digests = new Map<string, string>();

  for (const [index, line] of text
    .split('\n')
    .map((value) => value.trim())
    .entries()) {
    if (line === '') {
      continue;
    }

    const parsed = linePattern.exec(line);

    if (parsed === null) {
      return invalid(
        `line ${String(index + 1)} of the fingerprint file is not sha256sum output; pass the output of sha256sum nixie.db keys.db`,
      );
    }

    const digest = parsed.groups?.['digest'];
    const name = parsed.groups?.['name'];

    if (digest === undefined || name === undefined) {
      return invalid(
        `line ${String(index + 1)} of the fingerprint file is not sha256sum output; pass the output of sha256sum nixie.db keys.db`,
      );
    }

    if (name !== 'nixie.db' && name !== 'keys.db') {
      return invalid(`the fingerprint names ${name}; name only nixie.db and keys.db`);
    }

    if (digests.has(name)) {
      return invalid(`the fingerprint names ${name} twice`);
    }

    digests.set(name, digest);
  }

  const nixieDB = digests.get('nixie.db');
  const keysDB = digests.get('keys.db');

  if (nixieDB === undefined || keysDB === undefined) {
    return invalid(
      'the fingerprint must name both nixie.db and keys.db; run sha256sum nixie.db keys.db in the stopped v1 data directory',
    );
  }

  return { kind: 'valid', fingerprint: { nixieDB, keysDB } };
}

function invalid(detail: string): ParsedFingerprint {
  return { kind: 'invalid', refusal: { code: 'fingerprint-invalid', detail } };
}
