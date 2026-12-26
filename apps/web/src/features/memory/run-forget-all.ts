import type { InputOf, OutputOf } from '@heynixie/contract';
import invariant from 'tiny-invariant';

export interface ForgetProgress {
  readonly forgotten: number;
  readonly left: number;
}

export interface RunForgetAllOptions {
  // Told after each item that goes.
  readonly onProgress: (progress: ForgetProgress) => void;

  // Leaves the rest once it aborts.
  readonly signal: AbortSignal;
}

// Forgets every item in an action of its own, so nixie answers other requests in between. A failure
// throws and leaves the rest. Returns how many went.
export async function runForgetAll(
  forget: (input: InputOf<'memory.forget'>) => Promise<OutputOf<'memory.forget'>>,
  options: RunForgetAllOptions,
): Promise<number> {
  let answer = await forget({ all: true });

  let forgotten = 0;

  for (;;) {
    invariant(answer.left !== undefined, 'a forget of everything counts what is left');

    const left = answer.left;

    forgotten += answer.itemIDs.length;

    options.onProgress({ forgotten, left: left.items });

    if (left.items === 0 || options.signal.aborted) {
      return forgotten;
    }

    answer = await forget({ all: true, startedAtMs: left.startedAtMs });
  }
}
