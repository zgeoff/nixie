import type { Next } from '@heynixie/script-replay';
import { nextSchema } from './next-schema.ts';

// What a child wrote of its replay. A script can change what its own child writes, so anything else
// counts as a child that broke.
export function parseNext(text: string): Next {
  try {
    return nextSchema.parse(JSON.parse(text));
  } catch {
    return { kind: 'broke' };
  }
}
