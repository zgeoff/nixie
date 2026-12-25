import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CONNECTION_SUBJECT_TYPE, IMAGE_KINDS } from '../constants.ts';
import type { ImagesParts, ImagesScope } from '../types.ts';

const disconnectInput = z.strictObject({
  provider: z.string().max(64).describe("The provider's ID, as images.read-settings gives it."),
});

// Its key goes in this commit. A draw that waits for it then fails with no charge.
export function buildDisconnect(
  parts: ImagesParts,
): Operation<ImagesScope, z.infer<typeof disconnectInput>, boolean> {
  return {
    description: 'Disconnects an image provider, and erases its key. The pictures stay.',
    input: disconnectInput,
    output: z.boolean().describe('Whether it was connected.'),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
    }),
    describe: (input) => ({
      sentence: `Disconnect ${
        parts.options.providers.find((provider) => provider.id === input.provider)?.name ??
        input.provider
      } from drawing pictures`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const kept = await tx.db
        .selectFrom('images_keys')
        .select(['subject_id', 'ref'])
        .where('provider', '=', input.provider)
        .executeTakeFirst();

      if (kept === undefined) {
        return done(false);
      }

      await parts.keys.remove(tx, kept.ref);

      await tx.append({
        kind: IMAGE_KINDS.disconnected,
        subject: { type: CONNECTION_SUBJECT_TYPE, id: kept.subject_id },
        clear: { provider: input.provider },
      });

      return done(true);
    },
  };
}
