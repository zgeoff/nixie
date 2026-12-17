import type { ImportTarget } from '../../run/types.ts';
import { stopAt } from './stop-at.ts';

// Wraps a target with the stop points the interruption checks kill at: after the target file is
// created and before the store opens, after the first staged write, inside the conversion window, and on each side of activation.
export function createStoppingTarget(target: ImportTarget): ImportTarget {
  return {
    ...target,
    openStore: (path) => {
      stopAt('created');

      return target.openStore(path);
    },
    stage: async (store, keyRing, actors) => {
      const staged = await target.stage(store, keyRing, actors);

      if (staged.kind !== 'staged') {
        return staged;
      }

      let writes = 0;

      return {
        kind: 'staged',
        staged: {
          ...staged.staged,
          write: async (work) => {
            const result = await staged.staged.write(work);

            writes += 1;

            if (writes === 1) {
              stopAt('writing');
            }

            return result;
          },
          convert: (work) =>
            staged.staged.convert((session) => {
              stopAt('converting');

              return work(session);
            }),
          activate: async (summary) => {
            stopAt('staged');

            const activated = await staged.staged.activate(summary);

            stopAt('activated');

            return activated;
          },
        },
      };
    },
  };
}
