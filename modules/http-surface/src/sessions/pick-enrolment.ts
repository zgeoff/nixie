import type { WireActionResult } from '@heynixie/contract';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { Diverged } from '../types.ts';

const enrolled = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('enrolled'), sessionID: z.string(), token: z.string() }),
  z.object({ kind: z.literal('invalid-code') }),
  z.object({ kind: z.literal('reused') }),
]);

type Enrolment = z.output<typeof enrolled> | { readonly kind: 'stopped' };

// What a sign-in came to. Any other end of the action is a fault in the wiring, such as a policy that
// asks about a sign-in, so it throws.
export function pickEnrolment(result: WireActionResult | Diverged): Enrolment {
  return match(result)
    .returnType<Enrolment>()
    .with({ kind: 'done' }, (done) => enrolled.parse(done.value))
    .with({ kind: 'stopped' }, () => ({ kind: 'stopped' }))
    .with({ kind: 'invalid' }, (invalid) => {
      if (invalid.issues.every((issue) => issue.path[0] === 'code')) {
        return { kind: 'invalid-code' };
      }

      throw new Error('devices.enrol refused what the contract let through');
    })
    .with(
      { kind: 'asked' },
      { kind: 'denied' },
      { kind: 'diverged' },
      { kind: 'expired' },
      { kind: 'failed' },
      { kind: 'refused' },
      { kind: 'rejected' },
      { kind: 'revoked' },
      { kind: 'sending' },
      { kind: 'sent' },
      { kind: 'unreachable' },
      { kind: 'withdrawn' },
      (other) => {
        throw new Error(`devices.enrol ended ${other.kind}`);
      },
    )
    .exhaustive();
}
