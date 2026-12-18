import { done, field, refuse } from '@heynixie/kernel';
import type { Impact, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { BYTES_SUBJECT_TYPE, FILE_KINDS } from '../constants.ts';
import type { HeldFile } from '../life/create-held-files.ts';
import type { FilesScope, UploadRule } from '../types.ts';

const uploadInput = z.object({
  name: z.string().min(1).max(255),
  mediaType: z.string(),
  bytes: z.int().min(1),
  durationMs: z.int().min(0).exactOptional(),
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

export interface UploadDeps {
  readonly uploads: readonly UploadRule[];

  // Holds the upload's place until its bytes come.
  readonly expect: (fileID: string, held: Omit<HeldFile, 'key' | 'isUpload' | 'isStored'>) => void;
}

type UploadOperation = Operation<
  FilesScope,
  z.infer<typeof uploadInput>,
  z.infer<typeof uploadOutput>,
  z.infer<typeof uploadRefusal>
>;

// Says that a file is coming, under the session that sends it. The bytes follow outside the action,
// so no record holds them.
export function buildUploadFile(deps: UploadDeps): UploadOperation {
  return {
    description: 'Makes room for a file the user is about to send.',
    input: uploadInput,
    output: uploadOutput,
    refusal: uploadRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'too-big' ? 'The file is too big.' : 'nixie takes no file of this type.',
    check: (input) => {
      const rule = deps.uploads.find((entry) => entry.types.includes(input.mediaType));

      if (rule === undefined) {
        return refuse({
          kind: 'wrong-type' as const,
          types: deps.uploads.flatMap((entry) => [...entry.types]),
        });
      }

      return input.bytes > rule.maxBytes
        ? refuse({ kind: 'too-big' as const, maxBytes: rule.maxBytes })
        : undefined;
    },
    impact: () => WRITES,

    // Without the name, which would outlive the file here.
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
          name: input.name,
          mediaType: input.mediaType,
          bytes: input.bytes,
          durationMs: input.durationMs ?? null,
          action: { actor: tx.action.actor, cause: tx.action.cause },
        });
      });

      return done({ file: fileID });
    },
  };
}
