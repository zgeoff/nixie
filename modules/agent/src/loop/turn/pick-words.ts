import type { LoopPayload, WordedKind } from './loop-payload-schemas.ts';
import { parseOpened } from './parse-opened.ts';
import type { Opened } from './types.ts';

// The words of an opened record, or null when it holds none that can be read.
export function pickWords<Kind extends WordedKind>(
  kind: Kind,
  opened: Opened | undefined,
): LoopPayload<Kind> | null {
  const parsed = parseOpened(kind, opened);

  return parsed?.kind === 'present' ? parsed.payload : null;
}
