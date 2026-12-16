import type { Operation, WriteTx } from './types.ts';

// Lets a feature write an operation inline with its input, output and prepared types inferred. A
// run that returns a promise fails the type check, because core runs every operation inside one
// synchronous transaction; work that must await goes in prepare.
export function operation<Input, Output, Prepared = undefined>(
  spec: Operation<Input, Output, Prepared> &
    (Output extends PromiseLike<unknown>
      ? {
          readonly run: (
            tx: WriteTx,
            input: Input,
            prepared: Prepared,
          ) => 'run must be synchronous';
        }
      : unknown),
): Operation<Input, Output, Prepared> {
  return spec;
}
