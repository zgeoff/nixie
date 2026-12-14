import { withSeededNote } from './with-seeded-note';
import type { BootFiles } from './write-boot-files';

export interface BegunNoteForgetSeed {
  readonly noteID: string;
  readonly shortID: string;
}

// Leaves the data where a note forget stops after its first transaction: erasure.started is
// written, no key has gone, and nothing else ran. No nixie may hold the data's writer lock.
export function seedBegunNoteForget(
  nixie: Pick<BootFiles, 'dataDir' | 'deploymentKey'>,
): Promise<BegunNoteForgetSeed> {
  return withSeededNote(
    nixie,
    { title: 'Boiler notes', body: 'The boiler trips after a cold night.' },
    async (notebook, shortID) => {
      const begun = await notebook.beginForget({ note: shortID });

      if (begun.status !== 'begun') {
        throw new Error('the seed forget did not begin');
      }

      return { noteID: begun.noteID, shortID };
    },
  );
}
