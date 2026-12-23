import { readFile } from 'node:fs/promises';
import { digestFixedToken } from '@heynixie/devices';
import { parseReaderTokens } from './parse-reader-tokens.ts';

type ReadTokens =
  | { readonly kind: 'read'; readonly digests: readonly string[] }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// The digest of each token in the mounted file, or none when no file is set. Each token joins the
// known secrets, so the scrub finds it in whatever nixie keeps.
export async function readReaderTokens(
  path: string | null,
  mountedSecrets: Set<string>,
): Promise<ReadTokens> {
  if (path === null) {
    return { kind: 'read', digests: [] };
  }

  let text: string;

  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    const issue = error instanceof Error ? error.message : String(error);

    return refuse(path, issue);
  }

  const parsed = parseReaderTokens(text);

  if (parsed.kind === 'invalid') {
    return refuse(path, parsed.issue);
  }

  for (const token of parsed.tokens) {
    mountedSecrets.add(token);
  }

  return { kind: 'read', digests: parsed.tokens.map((token) => digestFixedToken(token)) };
}

function refuse(path: string, issue: string): ReadTokens {
  return {
    kind: 'refused',
    reason: 'reader-tokens',
    detail: `${issue}; correct the file ${path} that NIXIE_READER_TOKENS names, or unset it`,
  };
}
