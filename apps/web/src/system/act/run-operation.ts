import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { pickActDone } from './read-done.ts';
import type { ActDone } from './read-done.ts';
import type { Press } from './types.ts';

// Runs an operation for a page's change, and answers how it ended when nixie took it, or throws how
// it ended otherwise. A page that reads a value and changes nothing calls runRead.
export async function runOperation<Name extends OperationName>(
  press: Press<Name>,
  input: InputOf<Name>,
): Promise<ActDone<OutputOf<Name>>> {
  const ended = await press.run(input);

  return pickActDone(press.name, ended);
}
