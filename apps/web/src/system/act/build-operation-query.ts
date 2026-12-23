import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { queryOptions } from '@tanstack/react-query';
import type { NixieClient } from '../types.ts';
import { runRead } from './run-read.ts';

// A read through an operation, cached under the operation's name, so a live event can read every
// input of that operation again by its name alone.
export function buildOperationQuery<Name extends OperationName>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
) {
  return queryOptions({
    queryKey: [...buildOperationKey(name), input],
    queryFn: (): Promise<OutputOf<Name>> => runRead(nixie, name, input),
  });
}

export function buildOperationKey(name: OperationName): readonly ['operation', string] {
  return ['operation', name];
}
