import type { InputOf, OutputOf } from '@heynixie/contract';
import invariant from 'tiny-invariant';

export interface ForgetProgress {
  readonly forgotten: number;
  readonly left: number;
}

export type Inventory = NonNullable<NonNullable<OutputOf<'memory.forget'>['left']>['inventory']>;

export interface RunForgetAllOptions {
  readonly inventory: Inventory;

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
  let forgotten = 0;
  let left: OutputOf<'memory.forget'>['left'];

  while (left?.items !== 0 && !options.signal.aborted) {
    const expectedInventory = left === undefined ? options.inventory : left.inventory;

    invariant(expectedInventory !== undefined, 'each forget checks the remaining inventory');

    const answer: OutputOf<'memory.forget'> = await forget({
      all: true,
      expectedInventory,
      startedAtMs: left?.startedAtMs ?? null,
    });

    invariant(answer.left !== undefined, 'a forget of everything counts what is left');

    left = answer.left;
    forgotten += answer.itemIDs.length;

    options.onProgress({ forgotten, left: left.items });
  }

  return forgotten;
}
