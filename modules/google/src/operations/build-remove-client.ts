import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CLIENT_KINDS, CLIENT_SUBJECT_TYPE } from '../constants.ts';
import { readClientUser } from '../state/read-client-user.ts';
import { readClient } from '../state/read-client.ts';
import type { GoogleClients, GoogleScope, GoogleSignIns } from '../types.ts';
import { clientInUse, describeClientInUse } from './client-in-use.ts';
import { NO_CLIENT_WORDS, noClient } from './no-client.ts';

const removeInput = z.strictObject({});
const removeRefusal = z.discriminatedUnion('kind', [noClient, clientInUse]);

export function buildRemoveClient(
  clients: Pick<GoogleClients, 'remove'>,
  signIns: Pick<GoogleSignIns, 'list'>,
): Operation<GoogleScope, z.infer<typeof removeInput>, null, z.infer<typeof removeRefusal>> {
  const readRemovable = async (tx: ReadTx<GoogleScope>) => {
    const client = await readClient(tx);

    if (client === null) {
      return refuse({ kind: 'no-client' as const });
    }

    const by = await readClientUser(tx, signIns);

    return by === null
      ? ({ kind: 'removable', client } as const)
      : refuse({ kind: 'client-in-use' as const, by });
  };

  return {
    description: 'Removes the OAuth client of your Google project, and erases its secret.',
    input: removeInput,
    output: z.null(),
    refusal: removeRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-client' ? NO_CLIENT_WORDS : describeClientInUse(refusal),
    check: async (_input, tx) => {
      const found = await readRemovable(tx);

      return found.kind === 'removable' ? undefined : found;
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Remove the Google client', fields: [] }),
    apply: async (tx) => {
      const found = await readRemovable(tx);

      if (found.kind !== 'removable') {
        return found;
      }

      await clients.remove(tx, found.client.secretRef);

      await tx.append({
        kind: CLIENT_KINDS.removed,
        subject: { type: CLIENT_SUBJECT_TYPE, id: found.client.subjectID },
      });

      return done(null);
    },
  };
}
