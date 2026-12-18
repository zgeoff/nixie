import type { SendOut } from '@heynixie/agent';
import type { WorkerContext } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { Keyrings } from '../providers/read-connection.ts';
import type { CodeSignIn, ModelsScope } from '../types.ts';
import { EXPIRED_REASON, NO_CODE_REASON } from './constants.ts';
import { readPending } from './read-pending.ts';
import { writeAccepted } from './write-accepted.ts';
import { writeFailed } from './write-failed.ts';
import { writeStarted } from './write-started.ts';

export interface SignInDeps {
  readonly codes: readonly { readonly id: string; readonly signIn: CodeSignIn }[];
  readonly keyrings: Keyrings;
  readonly send: SendOut;

  // When each provider may be asked again, since any commit wakes the worker.
  readonly nextAtMs: Map<string, number>;
}

// Takes each provider's sign-in one step further, and says when the first of them wants another.
export async function runSignIns(
  context: WorkerContext<ModelsScope>,
  deps: SignInDeps,
): Promise<{ readonly nextAtMs: number | null }> {
  const times = [];

  for (const code of deps.codes) {
    const time = await runSignIn(context, code, deps);

    times.push(time);
  }

  const due = times.filter((time) => time !== null);

  return { nextAtMs: due.length === 0 ? null : Math.min(...due) };
}

// Gets a code for the user, asks the provider whether they entered it, and keeps the token that comes
// back. It runs outside any action, and the token goes from the answer into the secret and nowhere else.
async function runSignIn(
  context: WorkerContext<ModelsScope>,
  code: SignInDeps['codes'][number],
  deps: SignInDeps,
): Promise<number | null> {
  const pending = await context.read((tx) => readPending(tx, code.id));

  if (pending === null) {
    return null;
  }

  if (pending.expiresAtMs <= context.atMs) {
    const reason = pending.state === 'asked' ? NO_CODE_REASON : EXPIRED_REASON;

    await context.write((tx) => writeFailed(tx, code.id, pending.subjectID, reason));

    return null;
  }

  if (pending.state === 'asked') {
    const started = await code.signIn.start(deps.send, context.signal);

    await context.write((tx) =>
      started.kind === 'off'
        ? writeFailed(tx, code.id, pending.subjectID, started.reason)
        : writeStarted(tx, code.id, pending.subjectID, started),
    );

    deps.nextAtMs.delete(code.id);

    return started.kind === 'off' ? null : context.atMs + started.everyMs;
  }

  const waitUntilMs = deps.nextAtMs.get(code.id) ?? 0;

  if (waitUntilMs > context.atMs) {
    return waitUntilMs;
  }

  const nextAtMs = context.atMs + pending.everyMs;

  deps.nextAtMs.set(code.id, nextAtMs);

  const checked = await code.signIn.check(pending.handle, deps.send, context.signal);

  return match(checked)
    .with({ kind: 'waiting' }, () => Promise.resolve(Math.min(nextAtMs, pending.expiresAtMs)))
    .with({ kind: 'accepted' }, async (accepted) => {
      const keyring = deps.keyrings[code.id];

      if (keyring !== undefined) {
        await context.write((tx) =>
          writeAccepted(tx, keyring, {
            provider: code.id,
            subjectID: pending.subjectID,
            token: accepted.token,
            account: accepted.account,
          }),
        );
      }

      return null;
    })
    .with({ kind: 'refused' }, async (refused) => {
      await context.write((tx) => writeFailed(tx, code.id, pending.subjectID, refused.reason));

      return null;
    })
    .exhaustive();
}
