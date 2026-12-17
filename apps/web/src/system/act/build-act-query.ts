import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { queryOptions } from '@tanstack/react-query';
import type { NixieClient } from '../types.ts';
import { readDone } from './read-done.ts';

// A read through an operation, cached under the operation's name, so a live event can read every
// input of that operation again by its name alone.
export function buildActQuery<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
) {
  return queryOptions({
    queryKey: [...buildActKey(name), input],
    queryFn: async (): Promise<OutputOf<Name>> => {
      const result = await nixie.client.act(name, input);

      return readDone(name, result);
    },
  });
}

export function buildActKey(name: OperationName): readonly ['act', string] {
  return ['act', name];
}
