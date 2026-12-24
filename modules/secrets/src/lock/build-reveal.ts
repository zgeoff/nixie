import { done, refuse } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { lockInputs } from './lock-inputs.ts';
import type { LocksKit, LocksReadTx } from './types.ts';

export type Revealed =
  | { readonly kind: 'opened'; readonly value: string }

  // gone, or of a use that shows no value
  | { readonly kind: 'not-found' }

  // it is locked, and this action has no key of a tap for it
  | { readonly kind: 'locked' };

type ReadRevealed = (tx: LocksReadTx, ref: string, actionID: ActionID) => Promise<Revealed>;

const SENTENCES = {
  'not-found': 'nixie has no secret there that it can show.',
  locked: 'That secret is locked. Open it with a passkey that has a copy of the lock’s key.',
} as const;

// Shows one value to the page that asked. The log keeps a digest of it alone, so a lost answer takes
// another press.
export function buildReveal(kit: LocksKit, readRevealed: ReadRevealed) {
  return kit.operation({
    description: 'Shows one saved secret, by its ref, on the page that asked.',
    input: lockInputs.reveal,
    output: z.object({ value: z.string() }),
    refusal: z.object({ kind: z.enum(['not-found', 'locked']) }),
    describeRefusal: (refusal) => SENTENCES[refusal.kind],
    secret: { output: ['value'] },
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Show a saved secret', fields: [] }),
    apply: async (tx, input) => {
      const revealed = await readRevealed(tx, input.ref, tx.action.id);

      return match(revealed)
        .with({ kind: 'opened' }, (opened) => done({ value: opened.value }))
        .with({ kind: 'not-found' }, { kind: 'locked' }, (closed) => refuse({ kind: closed.kind }))
        .exhaustive();
    },
  });
}
