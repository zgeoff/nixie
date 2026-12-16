import { readFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import type { ImportTarget } from '../run/types.ts';

// A target with no features: enough for core to stage, import and activate v1 history alone.
export function createTestTarget(): ImportTarget {
  return {
    features: [],
    openKeyRing: (rootKeyPath) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(rootKeyPath))),
    }),
  };
}
