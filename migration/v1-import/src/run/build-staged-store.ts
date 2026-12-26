import type { StagedStore } from '../extension/types.ts';
import { historySystemActorID } from '../history/build-history-imports.ts';
import type { ImportedActor, StagedParts, StagedTarget } from './types.ts';

// What an importer writes and reads through, over the staged store of the step that it runs in.
export function buildStagedStore(
  staged: StagedTarget,
  eventIDs: ReadonlyMap<number, string>,
  parts: StagedParts,
): StagedStore {
  return {
    write: (work) => staged.write(work),
    read: (work) => staged.read(work),
    eventIDOf: (sequence) => {
      const eventID = eventIDs.get(sequence);

      if (eventID === undefined) {
        throw new Error(`no v1 record has sequence ${String(sequence)}`);
      }

      return eventID;
    },
    actors: {
      ownerID: pickActorID(parts.actors, 'owner'),
      assistantID: pickActorID(parts.actors, 'assistant'),
      systemID: historySystemActorID,
    },
    files: parts.files,
    fingerprint: parts.fingerprint,
  };
}

function pickActorID(actors: readonly ImportedActor[], role: ImportedActor['role']): string {
  const actor = actors.find((candidate) => candidate.role === role);

  if (actor === undefined) {
    throw new Error(`the import stages no ${role} actor`);
  }

  return actor.id;
}
