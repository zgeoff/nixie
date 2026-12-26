import type { InputOf, OutputOf } from '@heynixie/contract';
import invariant from 'tiny-invariant';

export interface ForgetProgress {
  readonly forgotten: number;
  readonly left: number;
}

// Forgets every item in an action of its own, so nixie answers other requests in between. Each item
// that goes is told to onProgress, and a failure throws and leaves the rest. Returns how many went.
export async function runForgetAll(
  forget: (input: InputOf<'memory.forget'>) => Promise<OutputOf<'memory.forget'>>,
  onProgress: (progress: ForgetProgress) => void,
): Promise<number> {
  let answer = await forget({ all: true });

  let forgotten = 0;

  for (;;) {
    invariant(answer.left !== undefined, 'a forget of everything counts what is left');

    const left = answer.left;

    forgotten += answer.itemIDs.length;

    onProgress({ forgotten, left: left.items });

    if (left.items === 0) {
      return forgotten;
    }

    answer = await forget({ all: true, startedAtMs: left.startedAtMs });
  }
}
