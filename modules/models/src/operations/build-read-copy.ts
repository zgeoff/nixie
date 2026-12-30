import type { Files, StagedFile } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { COPY_SUBJECT_TYPE } from '../copies/constants.ts';
import type { CopyPorts } from '../copies/create-copy-ports.ts';
import { readCopyKey } from '../copies/read-copy-key.ts';
import { readInspectionPermission } from '../copies/read-inspection-permission.ts';
import type { ModelInspection } from '../copies/types.ts';
import type { ModelsScope } from '../types.ts';

const readCopyInput = z.strictObject({
  requestID: z.string().describe("The request's ID, as models_read_copies gives it."),
});

const readCopyOutput = z.strictObject({ bytes: z.int(), fileID: field.file().exactOptional() });
const readCopyRefusal = z.strictObject({ kind: z.enum(['no-copy', 'damaged']) });

type Prepared =
  | { readonly kind: 'staged'; readonly staged: StagedFile }
  | { readonly kind: 'direct' }
  | { readonly kind: 'no-copy' }
  | { readonly kind: 'damaged' };

export function buildReadCopy(
  copies: Pick<CopyPorts, 'readCopyBody'> | null,
  files: Pick<Files, 'stage' | 'save'>,
  ownerActorID: string | undefined,
  inspection?: ModelInspection,
): Operation<
  ModelsScope,
  z.infer<typeof readCopyInput>,
  z.infer<typeof readCopyOutput>,
  z.infer<typeof readCopyRefusal>,
  Prepared
> {
  return {
    description:
      'Opens a kept model request as a JSON file and returns its file ID and size. Use it to inspect what nixie sent to a model. Use models_read_copies to find the request ID.',
    input: readCopyInput,
    output: readCopyOutput,
    refusal: readCopyRefusal,
    describeRefusal: (refused) =>
      match(refused.kind)
        .with('no-copy', () => 'nixie has no copy of that request.')
        .with('damaged', () => "nixie can't open its record of that copy.")
        .exhaustive(),
    impact: (input, tx) => ({
      ...READS_MODELS,
      uses: [{ type: COPY_SUBJECT_TYPE, id: input.requestID }],
      ...(tx.action.actor.id === ownerActorID ? {} : { changesData: true, undoable: true }),
    }),
    describe: () => ({ sentence: 'Open the copy of a model request', fields: [] }),
    prepare: async (input, context): Promise<Prepared> => {
      if (context.action.actor.id === ownerActorID) {
        return { kind: 'direct' };
      }

      if (
        inspection !== undefined &&
        (await context.read((tx) =>
          readInspectionPermission(
            { ...tx, action: context.action },
            inspection,
            input,
            'download',
          ),
        )) === null
      ) {
        return { kind: 'no-copy' };
      }

      const copy = await copies?.readCopyBody(input.requestID, {
        read: (work) => context.read((tx) => work(tx.wired)),
      });

      if (copy?.kind !== 'read') {
        return { kind: copy?.kind === 'damaged' ? 'damaged' : 'no-copy' };
      }

      const staged = await files.stage({ ...copy.file, bytes: copy.bytes }, context);

      return { kind: 'staged', staged };
    },
    apply: async (tx, input, prepared) => {
      if (prepared.kind === 'no-copy' || prepared.kind === 'damaged') {
        return refuse({ kind: prepared.kind });
      }

      if (
        inspection !== undefined &&
        (await readInspectionPermission(tx, inspection, input, 'download')) === null
      ) {
        return refuse({ kind: 'no-copy' as const });
      }

      const read = await readCopyKey(tx, input.requestID);

      if (read === null || read === 'damaged') {
        return refuse({ kind: read === null ? ('no-copy' as const) : ('damaged' as const) });
      }

      if (prepared.kind === 'direct') {
        return done({ bytes: read.bytes });
      }

      const file = await files.save(tx.wired, prepared.staged, {
        madeWith: { type: COPY_SUBJECT_TYPE, id: input.requestID },
        isListed: false,
      });

      return done({ bytes: file.bytes, fileID: file.id });
    },
  };
}
