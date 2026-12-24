import { done, refuse } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { SecretsKit, SecretsTx } from './types.ts';

export type Revealed =
  | { readonly kind: 'opened'; readonly value: string }

  // gone, or of a use that shows no value
  | { readonly kind: 'not-found' }

  // it is sealed, and this action has no key for it
  | { readonly kind: 'locked' };

type ReadRevealed = (tx: SecretsTx, ref: string, actionID: ActionID) => Promise<Revealed>;

// Shows one value to the page that asked. The log keeps nothing of it, so a lost answer takes
// another press.
export function buildReveal(kit: SecretsKit, closed: string, readRevealed: ReadRevealed) {
  return kit.operation({
    description: 'Shows one saved secret, by its ref, on the page that asked.',
    input: z.object({ ref: z.string().min(1).max(500) }),
    output: z.object({ value: z.string() }),
    refusal: z.object({ kind: z.enum(['not-found', 'locked']) }),
    describeRefusal: (refusal) =>
      refusal.kind === 'locked' ? closed : 'nixie has no secret there that it can show.',
    secret: { output: ['value'] },
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Show a saved secret', fields: [] }),
    apply: async (tx, input) => {
      const revealed = await readRevealed(tx, input.ref, tx.action.id);

      return match(revealed)
        .with({ kind: 'opened' }, (opened) => done({ value: opened.value }))
        .with({ kind: 'not-found' }, { kind: 'locked' }, (other) => refuse({ kind: other.kind }))
        .exhaustive();
    },
  });
}
