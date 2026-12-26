import { guardBody } from '@heynixie/logger';
import type { AnswerGuest } from '@heynixie/sandbox';
import type { SandboxLife } from './types.ts';
import { writeFailure } from './write-failure.ts';

interface AnsweredSandbox {
  readonly sandboxID: string;
  readonly kind: string;
}

// The answer with each of its failures reported. The runtime's server would print one instead, with
// the words of the guest or of whoever the guest asked.
export function watchAnswer(
  life: SandboxLife,
  sandbox: AnsweredSandbox,
  answer: AnswerGuest | null,
): AnswerGuest | null {
  if (answer === null) {
    return null;
  }

  const onFault = (error: unknown): void => {
    writeFailure(life, { ...sandbox, doing: 'answer', error });
  };

  return async (request) => {
    try {
      const answered = await answer(request);

      return guardBody(answered, onFault);
    } catch (error) {
      onFault(error);

      return new Response(null, { status: 500 });
    }
  };
}
