import type { wiredKey } from '../feature-kit/wired-key.ts';
import type { Installed } from '../host/policy/types.ts';

export interface WiredTx extends WiredRead {
  readonly [wiredKey]: 'write';
}

export interface WiredRead {
  readonly [wiredKey]: 'read' | 'write';

  // What is installed now, for a policy to judge what a server brings while nixie runs.
  readonly readInstalled: () => Installed;
  readonly hasFeature: (name: string) => boolean;
}

export interface NoIntent {
  readonly kind: 'no-intent';
}

export type WiredPort<Args extends readonly unknown[], R> = (
  tx: WiredTx,
  ...args: Args
) => Promise<R>;

export type WiredReadPort<Args extends readonly unknown[], R> = (
  tx: WiredRead,
  ...args: Args
) => Promise<R>;
