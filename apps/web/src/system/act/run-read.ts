import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { NixieClient } from '../types.ts';
import { readDone } from './read-done.ts';

// Runs an operation whose value the page reads, and answers the value or throws how it ended.
export async function runRead<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
): Promise<OutputOf<Name>> {
  const result = await nixie.client.act(name, input);

  return readDone(name, result);
}
