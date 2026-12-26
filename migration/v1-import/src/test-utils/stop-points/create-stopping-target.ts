import type { Creation, ImportTarget } from '../../run/types.ts';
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
    create: async (creation) => {
      const writeHistoryToStop: Creation['writeHistory'] = (staged) => {
        let writes = 0;

        return creation.writeHistory({
          ...staged,
          write: async (work) => {
            const result = await staged.write(work);

            writes += 1;

            if (writes === 1) {
              stopAt('writing');
            }

            return result;
          },
        });
      };

      const writeDefinitionsToStop: Creation['writeDefinitions'] = async (staged) => {
        const summary = await creation.writeDefinitions({
          ...staged,
          convert: (work) =>
            staged.convert((session) => {
              stopAt('converting');

              return work(session);
            }),
        });

        stopAt('staged');

        return summary;
      };

      const created = await target.create({
        ...creation,
        writeHistory: writeHistoryToStop,
        writeDefinitions: writeDefinitionsToStop,
      });

      stopAt('activated');

      return created;
    },
  };
}
