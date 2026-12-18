import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import { ASKING_MS, SIGN_IN_KINDS } from './constants.ts';
import { readPending } from './read-pending.ts';

const signInRefusal = z.object({ code: z.literal('no-plan') });

type SignInOperation = Operation<
  ModelsScope,
  Record<string, never>,
  null,
  z.infer<typeof signInRefusal>
>;

// Only notes that the user asked. The worker talks to the provider, so no part of the exchange is in an
// action's record, and models.read shows how it goes.
export function buildSignIn(hasPlan: boolean): SignInOperation {
  return {
    description:
      'Starts a sign-in to the model plan, such as a ChatGPT plan. models.read then shows the address and the code to enter there.',
    input: z.strictObject({}),
    output: z.null(),
    refusal: signInRefusal,
    describeRefusal: () => 'This nixie has no plan to sign in to.',
    impact: () => CHANGES_MODELS,
    describe: () => ({ sentence: 'Sign in to the model plan', fields: [] }),
    apply: async (tx) => {
      if (!hasPlan) {
        return refuse({ code: 'no-plan' as const });
      }

      const pending = await readPending(tx);

      // A second press keeps the code that the user may be typing in already.
      if (pending !== null && pending.expiresAtMs > tx.nowMs) {
        return done(null);
      }

      if (pending !== null) {
        await tx.forget({ type: 'models.login', id: pending.subjectID });
      }

      await tx.append({
        kind: SIGN_IN_KINDS.asked,
        subject: tx.newSubject('models.login'),
        clear: { expiresAtMs: tx.nowMs + ASKING_MS },
      });

      return done(null);
    },
  };
}
