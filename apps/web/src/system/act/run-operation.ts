import type { ActRequestOptions, InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { NixieClient } from '../types.ts';
import { pickActDone } from './read-done.ts';
import type { ActDone } from './read-done.ts';

// Runs an operation for a page's change, and answers how it ended when nixie took it, or throws how
// it ended otherwise. A page that reads the value calls runRead.
export async function runOperation<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  options?: ActRequestOptions,
): Promise<ActDone<OutputOf<Name>>> {
  const result = await nixie.client.act(name, input, options);

  return pickActDone(name, result);
}
