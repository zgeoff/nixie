import type { WorkerContext } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { match } from 'ts-pattern';
import type { ModelsScope, PlanLogin } from '../types.ts';
import { EXPIRED_REASON, NO_CODE_REASON } from './constants.ts';
import { readPending } from './read-pending.ts';
import { writeAccepted } from './write-accepted.ts';
import { writeFailed } from './write-failed.ts';
import { writeStarted } from './write-started.ts';

// When the provider may be asked again, since any commit wakes the worker.
export interface SignInPace {
  nextAtMs: number;
}

// Gets a code for the user, asks the provider whether they entered it, and keeps the token that comes
// back. It runs outside any action, and the token goes from the answer into the secret and nowhere else.
export async function runSignIn(
  context: WorkerContext<ModelsScope>,
  plan: PlanLogin,
  logins: SecretHandle,
  pace: SignInPace,
): Promise<{ readonly nextAtMs: number | null }> {
  const pending = await context.read(readPending);

  if (pending === null) {
    return { nextAtMs: null };
  }

  if (pending.expiresAtMs <= context.atMs) {
    const reason = pending.state === 'asked' ? NO_CODE_REASON : EXPIRED_REASON;

    await context.write((tx) => writeFailed(tx, pending.subjectID, reason));

    return { nextAtMs: null };
  }

  if (pending.state === 'asked') {
    const started = await plan.start(context.signal);

    await context.write((tx) =>
      started.kind === 'off'
        ? writeFailed(tx, pending.subjectID, started.reason)
        : writeStarted(tx, pending.subjectID, started),
    );

    pace.nextAtMs = 0;

    return { nextAtMs: started.kind === 'off' ? null : context.atMs + started.everyMs };
  }

  if (pace.nextAtMs > context.atMs) {
    return { nextAtMs: pace.nextAtMs };
  }

  pace.nextAtMs = context.atMs + pending.everyMs;

  const checked = await plan.check(pending.handle, context.signal);

  return match(checked)
    .with({ kind: 'waiting' }, () =>
      Promise.resolve({ nextAtMs: Math.min(pace.nextAtMs, pending.expiresAtMs) }),
    )
    .with({ kind: 'accepted' }, async (accepted) => {
      await context.write((tx) => writeAccepted(tx, logins, pending.subjectID, accepted));

      return { nextAtMs: null };
    })
    .with({ kind: 'refused' }, async (refused) => {
      await context.write((tx) => writeFailed(tx, pending.subjectID, refused.reason));

      return { nextAtMs: null };
    })
    .exhaustive();
}
