import { done, field, refuse } from '@heynixie/kernel';
import type { Impact, Operation, WiredRead } from '@heynixie/kernel';
import { z } from 'zod';
import { BYTES_SUBJECT_TYPE, FILE_KINDS } from '../constants.ts';
import type { HeldFile } from '../life/create-held-files.ts';
import { pickMediaType } from '../life/pick-media-type.ts';
import { pickUploadRule } from '../life/pick-upload-rule.ts';
import type { FilesScope, UploadRule } from '../types.ts';

const uploadInput = z.object({
  mediaType: z.string(),
  bytes: z.int().min(1),
});

const uploadOutput = z.object({ file: field.file() });
const typeNames = z.array(z.string());

const uploadRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wrong-type'), types: typeNames }),
  z.object({ kind: z.literal('too-big'), maxBytes: z.int() }),
]);

const WRITES: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export type ExpectedUpload = Pick<HeldFile, 'mediaType' | 'bytes' | 'action'>;

export interface UploadDeps {
  readonly uploads: readonly UploadRule[];

  // Holds the upload's place until its bytes come.
  readonly expect: (fileID: string, upload: ExpectedUpload) => void;
}

type UploadOperation = Operation<
  FilesScope,
  z.infer<typeof uploadInput>,
  z.infer<typeof uploadOutput>,
  z.infer<typeof uploadRefusal>
>;

// Says that a file is coming, under the actor and cause that send it. Its name and its bytes follow
// outside the action, so no record of an action holds them.
export function buildUploadFile(deps: UploadDeps): UploadOperation {
  return {
    description: 'Makes room for a file you are about to send.',
    input: uploadInput,
    output: uploadOutput,
    refusal: uploadRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'too-big' ? 'The file is too big.' : 'nixie takes no file of this type.',
    check: async (input, tx) => {
      const uploads = await readTakenUploads(tx.wired, deps.uploads);

      const rule = pickUploadRule(uploads, pickMediaType(input.mediaType));

      if (rule === undefined) {
        return refuse({
          kind: 'wrong-type' as const,
          types: uploads.flatMap((entry) => (entry.types === '*' ? [] : entry.types)),
        });
      }

      return input.bytes > rule.maxBytes
        ? refuse({ kind: 'too-big' as const, maxBytes: rule.maxBytes })
        : undefined;
    },
    impact: () => WRITES,
    describe: (input) => ({
      sentence: 'Upload a file',
      fields: [{ label: 'Type', value: input.mediaType }],
    }),
    apply: async (tx, input) => {
      const fileID = tx.newID();

      await tx.append({
        kind: FILE_KINDS.staged,
        subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
        clear: { atMs: tx.nowMs },
      });

      tx.afterCommit(() => {
        deps.expect(fileID, {
          mediaType: pickMediaType(input.mediaType),
          bytes: input.bytes,
          action: { actor: tx.action.actor, cause: tx.action.cause },
        });
      });

      return done({ file: fileID });
    },
  };
}

// The rules that are on now.
async function readTakenUploads(
  wired: WiredRead,
  uploads: readonly UploadRule[],
): Promise<readonly UploadRule[]> {
  const taken: UploadRule[] = [];

  for (const rule of uploads) {
    const isOn = rule.isOn === undefined ? true : await rule.isOn(wired);

    if (isOn) {
      taken.push(rule);
    }
  }

  return taken;
}
