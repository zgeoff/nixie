import type { NixieClient } from '@heynixie/contract';
import type { BrowserSignInReturn, FinishSignIn, FinishedSignIn, SignInReturn } from './types.ts';

export function makeSignInFinish(
  client: Pick<NixieClient, 'session'>,
  returned: BrowserSignInReturn,
): FinishSignIn {
  const asked: { answer: Promise<FinishedSignIn> | null } = { answer: null };

  const ask = async (given: SignInReturn): Promise<FinishedSignIn> => {
    try {
      const finished = await client.session.finishSignIn(given);

      if (finished.kind === 'refused' && finished.reason === 'try-again') {
        asked.answer = null;
      }

      return finished;
    } catch (error) {
      asked.answer = null;
      throw error;
    }
  };

  return () => {
    if (returned === null) {
      return Promise.resolve(null);
    }

    if (returned === 'incomplete') {
      return Promise.resolve({ kind: 'refused', reason: 'not-found' });
    }

    asked.answer ??= ask(returned);

    return asked.answer;
  };
}
