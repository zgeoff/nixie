import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTENER_KINDS, LISTENER_SUBJECT_TYPE } from '../constants.ts';
import { readConnection } from '../listener/read-connection.ts';
import type { Keys, Listener, RecordingsScope } from '../types.ts';

const disconnectInput = z.strictObject({});

// The key goes in this commit. The recordings that were sent stay.
export function buildDisconnect(
  listener: Listener,
  keys: Keys,
): Operation<RecordingsScope, z.output<typeof disconnectInput>, boolean> {
  return {
    description: `Disconnects ${listener.name} and erases its key. nixie still accepts recordings as files.`,
    input: disconnectInput,
    output: z.boolean().describe('Whether a key was kept.'),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
    }),
    describe: () => ({ sentence: `Erase the key for ${listener.name}`, fields: [] }),
    apply: async (tx) => {
      const connection = await readConnection(tx);

      if (connection === null) {
        return done(false);
      }

      await keys.remove(tx, connection.keyRef);

      await tx.append({
        kind: LISTENER_KINDS.disconnected,
        subject: { type: LISTENER_SUBJECT_TYPE, id: connection.subjectID },
      });

      return done(true);
    },
  };
}
