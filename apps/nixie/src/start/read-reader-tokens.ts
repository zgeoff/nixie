import { digestFixedToken } from '@heynixie/devices';
import { toSettledResult } from '@zgeoff/std';
import { parseReaderTokens } from './parse-reader-tokens.ts';
import type { MountedFiles } from './types.ts';

type ReadTokens =
  | { readonly kind: 'read'; readonly digests: readonly string[] }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// The digest of each token in the mounted file, or none when no file is set. Each token joins the
// known secrets, so the scrub finds it in whatever nixie keeps.
export async function readReaderTokens(
  path: string | null,
  mounted: MountedFiles,
): Promise<ReadTokens> {
  if (path === null) {
    return { kind: 'read', digests: [] };
  }

  const read = await toSettledResult(Promise.try(() => mounted.readText(path)));

  if (read.status === 'rejected') {
    const issue = read.reason instanceof Error ? read.reason.message : String(read.reason);

    return refuse(path, issue);
  }

  const parsed = parseReaderTokens(read.value);

  if (parsed.kind === 'invalid') {
    return refuse(path, parsed.issue);
  }

  for (const token of parsed.tokens) {
    mounted.secrets.add(token);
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
