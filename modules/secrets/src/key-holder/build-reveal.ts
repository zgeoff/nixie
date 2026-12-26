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

export interface RevealReads {
  // Why the secret's feature shows no value of it now, or null.
  readonly readRefusal: (tx: SecretsTx, ref: string) => Promise<string | null>;
  readonly readRevealed: (tx: SecretsTx, ref: string, actionID: ActionID) => Promise<Revealed>;
}

const absent = z.object({ kind: z.enum(['not-found', 'locked']) });
const withheld = z.object({ kind: z.literal('withheld'), message: z.string() });
const revealRefusal = z.discriminatedUnion('kind', [absent, withheld]);

// Shows one value to the page that asked. The log keeps nothing of it, so a lost answer takes
// another press.
export function buildReveal(kit: SecretsKit, closed: string, reads: RevealReads) {
  return kit.operation({
    description: 'Shows one saved secret, by its ref, on the page that asked.',
    input: z.object({ ref: z.string().min(1).max(500) }),
    output: z.object({ value: z.string() }),
    refusal: revealRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'locked' }, () => closed)
        .with({ kind: 'not-found' }, () => 'nixie has no secret there that it can show.')
        .with({ kind: 'withheld' }, (why) => why.message)
        .exhaustive(),
    secret: { output: ['value'] },
    check: async (input, tx) => {
      const message = await reads.readRefusal(tx, input.ref);

      return message === null ? undefined : refuse({ kind: 'withheld' as const, message });
    },
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Show a saved secret', fields: [] }),
    apply: async (tx, input) => {
      const message = await reads.readRefusal(tx, input.ref);

      if (message !== null) {
        return refuse({ kind: 'withheld' as const, message });
      }

      const revealed = await reads.readRevealed(tx, input.ref, tx.action.id);

      return match(revealed)
        .with({ kind: 'opened' }, (opened) => done({ value: opened.value }))
        .with({ kind: 'not-found' }, { kind: 'locked' }, (other) => refuse({ kind: other.kind }))
        .exhaustive();
    },
  });
}
