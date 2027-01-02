import { PlaceRefusedError } from '@heynixie/kernel';
import type { WorkerContext } from '@heynixie/kernel';
import type { ScopedHandle } from '@heynixie/secrets';
import { toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { CodeSignIn, ModelsScope } from '../types.ts';
import type { KeptSignIn } from './read-sign-in.ts';
import { writeAccepted } from './write-accepted.ts';
import { writeFailed } from './write-failed.ts';
import { writeStarted } from './write-started.ts';

export interface CodeProvider {
  readonly id: string;
  readonly connectionID: string;
  readonly signIn: CodeSignIn;
  readonly credential: ScopedHandle;
}

export interface Look {
  // How long until the next one, or null once the sign-in ended.
  readonly nextInMs: number | null;

  // Why the rules kept nixie from the provider, or null when they didn't.
  readonly block: string | null;
}

type LiveSignIn = Exclude<KeptSignIn, { state: 'failed' }>;

const OVER: Look = { nextInMs: null, block: null };
const START_AGAIN_MS = 5000;

// Asks the provider once: for a code, or whether the user typed it. Only the provider's own no ends
// the sign-in, so a look that failed is a wait. A failure is logged with no detail, which can quote
// the provider.
export async function runLook(
  context: WorkerContext<ModelsScope>,
  code: CodeProvider,
  signIn: LiveSignIn,
): Promise<Look> {
  const everyMs = signIn.state === 'asked' ? START_AGAIN_MS : signIn.everyMs;

  const looked = await toSettledResult(askProvider(context, code.signIn, signIn));

  const fail = async (reason: string): Promise<Look> => {
    await context.write((tx) =>
      writeFailed(tx, { connectionID: code.connectionID, subjectID: signIn.subjectID, reason }),
    );

    return OVER;
  };

  if (looked.status === 'rejected') {
    const error: unknown = looked.reason;
    const block = error instanceof PlaceRefusedError && !error.canClear ? error.message : null;

    context.log('sign-in.look-failed', { provider: code.id });

    // No code can come while the rules keep nixie away, and one that came still works.
    return block !== null && signIn.state === 'asked' ? fail(block) : { nextInMs: everyMs, block };
  }

  return match(looked.value)
    .returnType<Promise<Look>>()
    .with({ kind: 'started' }, async (started) => {
      // The page links there, so an address elsewhere could hand the code to a stranger.
      if (URL.parse(started.address)?.origin !== code.signIn.signInOrigin) {
        return fail('The provider named a page on another site, so nixie shows no code.');
      }

      await context.write((tx) => writeStarted(tx, code.connectionID, signIn.subjectID, started));

      return { nextInMs: started.everyMs, block: null };
    })
    .with({ kind: 'off' }, (off) => fail(off.reason))
    .with({ kind: 'waiting' }, () => Promise.resolve({ nextInMs: everyMs, block: null }))
    .with({ kind: 'accepted' }, async (accepted) => {
      await context.write((tx) =>
        writeAccepted(tx, {
          connectionID: code.connectionID,
          identity: accepted.identity,
          credential: code.credential,
          subjectID: signIn.subjectID,
          token: accepted.token,
          account: accepted.account,
        }),
      );

      return OVER;
    })
    .with({ kind: 'refused' }, (refused) => fail(refused.reason))
    .exhaustive();
}

type Answer = Awaited<ReturnType<CodeSignIn['start']> | ReturnType<CodeSignIn['check']>>;

function askProvider(
  context: WorkerContext<ModelsScope>,
  provider: CodeSignIn,
  signIn: LiveSignIn,
): Promise<Answer> {
  return match(signIn)
    .returnType<Promise<Answer>>()
    .with({ state: 'asked' }, () => provider.start(context.network, context.signal))
    .with({ state: 'waiting' }, (waiting) =>
      provider.check(waiting.handle, context.network, context.signal),
    )
    .exhaustive();
}
