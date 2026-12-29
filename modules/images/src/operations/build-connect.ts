import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CONNECTION_SUBJECT_TYPE, IMAGE_KINDS } from '../constants.ts';
import type { ImagesParts, ImagesScope } from '../types.ts';

// The secrets service cuts a key out of what a provider answers only from this length.
const MIN_KEY_CHARS = 8;

const providerField = z
  .string()
  .max(64)
  .describe("The provider's ID, as images.read-settings gives it.");

const connectInput = z.strictObject({
  provider: providerField,
  key: z
    .string()
    .trim()
    .min(MIN_KEY_CHARS, 'paste the whole key')
    .max(500)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .describe('The API key to paste.'),
});

const connectRefusal = z.object({ kind: z.literal('no-provider'), provider: z.string() });

// It makes no request, so a wrong key shows at the first draw. A new key keeps the ref of the one before,
// and a draw that waits then goes with the new one.
export function buildConnect(
  parts: ImagesParts,
): Operation<ImagesScope, z.infer<typeof connectInput>, null, z.infer<typeof connectRefusal>> {
  const find = (id: string) => parts.options.providers.find((provider) => provider.id === id);

  return {
    description:
      'Connects an image provider or replaces its key. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.',
    input: connectInput,
    output: z.null(),
    refusal: connectRefusal,
    describeRefusal: (refusal) => `This nixie has no image provider ${refusal.provider}.`,
    secret: { input: ['key'] },
    check: (input) =>
      find(input.provider) === undefined
        ? refuse({ kind: 'no-provider' as const, provider: input.provider })
        : undefined,
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
    }),
    describe: (input) => ({
      sentence: `Connect ${find(input.provider)?.name ?? input.provider} for drawing pictures`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const provider = find(input.provider);

      if (provider === undefined) {
        return refuse({ kind: 'no-provider' as const, provider: input.provider });
      }

      const kept = await tx.db
        .selectFrom('images_keys')
        .select(['subject_id', 'ref'])
        .where('provider', '=', provider.id)
        .executeTakeFirst();

      const keptAs =
        kept === undefined ? { label: `the ${provider.name} key for images` } : { ref: kept.ref };

      const put = await parts.keys.put(tx, {
        ...keptAs,
        value: input.key,
        sites: provider.keySites,
      });

      await tx.append({
        kind: IMAGE_KINDS.connected,
        subject:
          kept === undefined
            ? tx.newSubject(CONNECTION_SUBJECT_TYPE)
            : { type: CONNECTION_SUBJECT_TYPE, id: kept.subject_id },
        clear: { provider: provider.id, ref: put.ref },
      });

      return done(null);
    },
  };
}
