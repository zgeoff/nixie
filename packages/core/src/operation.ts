import type { Operation, WriteTx } from './types.ts';

// Lets a feature write an operation inline with its input and output types inferred. A run that
// returns a promise fails the type check, because core runs every operation inside one synchronous
// transaction.
export function operation<Input, Output>(
  spec: Operation<Input, Output> &
    (Output extends PromiseLike<unknown>
      ? { readonly run: (tx: WriteTx, input: Input) => 'run must be synchronous' }
      : unknown),
): Operation<Input, Output> {
  return spec;
}
