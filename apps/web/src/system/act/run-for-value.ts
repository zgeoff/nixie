import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { NoAnswerError } from './no-answer-error.ts';
import { readDone } from './read-done.ts';
import type { Press } from './types.ts';

// Runs an operation for a page's change, and answers the value it came back with, or throws how it
// ended otherwise.
export async function runForValue<Name extends OperationName>(
  press: Press<Name>,
  input: InputOf<Name>,
): Promise<OutputOf<Name>> {
  const ended = await press.run(input);

  if (ended.kind === 'no-answer') {
    throw new NoAnswerError(press.name);
  }

  return readDone(press.name, ended);
}
