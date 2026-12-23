import type { wiredKey } from '../feature-kit/wired-key.ts';
import type { Installed } from '../host/policy/types.ts';

export interface WiredTx {
  readonly [wiredKey]: 'write';
  readonly readInstalled: WiredRead['readInstalled'];
}

export interface WiredRead {
  readonly [wiredKey]: 'read' | 'write';

  // What is installed now, for a policy to judge what a server brings while nixie runs.
  readonly readInstalled: () => Installed;
}

export interface NoIntent {
  readonly kind: 'no-intent';
}
