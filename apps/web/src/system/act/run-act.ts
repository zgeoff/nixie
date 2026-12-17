import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { NixieClient } from '../types.ts';
import { readDone } from './read-done.ts';

// Runs an operation for a page's change, and answers its value or throws how it ended.
export async function runAct<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
): Promise<OutputOf<Name>> {
  const result = await nixie.client.act(name, input);

  return readDone(name, result);
}
