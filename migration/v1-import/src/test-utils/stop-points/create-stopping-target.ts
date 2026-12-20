import type { ImportTarget } from '../../run/types.ts';
import { stopAt } from './stop-at.ts';

// Wraps a target with the stop points the interruption checks kill at: after the target file is
// created and before the store opens, after the first staged write, inside the conversion window,
// once the import has returned its summary, and after activation.
export function createStoppingTarget(target: ImportTarget): ImportTarget {
  return {
    ...target,
    openStore: (path) => {
      stopAt('created');

      return target.openStore(path);
    },
    create: async (store, keyRing, actors, run) => {
      const created = await target.create(store, keyRing, actors, async (staged) => {
        let writes = 0;

        const summary = await run({
          ...staged,
          write: async (work) => {
            const result = await staged.write(work);

            writes += 1;

            if (writes === 1) {
              stopAt('writing');
            }

            return result;
          },
          convert: (work) =>
            staged.convert((session) => {
              stopAt('converting');

              return work(session);
            }),
        });

        stopAt('staged');

        return summary;
      });

      stopAt('activated');

      return created;
    },
  };
}
