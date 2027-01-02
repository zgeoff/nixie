import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { FILE_FIELDS, SHARED_FIELD, TRASH_EFFECT } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { getWrittenFile } from './get-written-file.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { toFileURL } from './to-file-url.ts';
import { writeSeenFile } from './write-seen-file.ts';

const trashInput = z.strictObject({ accountID: accountIDInput, fileID: fileIDInput });
const trashOutput = z.object({ accountID: accountIDSchema, fileID, isTrashed: z.literal(true) });
const trashPlan = z.object({ googleID: z.string() });

export function buildDriveTrash(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_trash',
    description:
      "Moves one file or folder in {{ owner.name }}'s Google Drive to the trash, which Google empties after 30 days. A folder takes all that it holds with it. Use it when {{ owner.name }} wants a file gone.",
    input: trashInput,
    content: [],
    output: trashOutput,
    effects: [TRASH_EFFECT],
    permission: 'drive',
    pickItemID: (input) => input.fileID,
    planSchema: trashPlan,
    sentence: 'Move a file to the trash of Google Drive',
    planChange: (asked) => ({
      kind: 'planned',
      plan: { googleID: parseFileFacts(asked.item).googleID },
      destinations: [],
      effect: TRASH_EFFECT,
      undoable: false,
    }),
    describe: (asked) => {
      const facts = parseFileFacts(asked.item).facts;

      return {
        sentence: `Move ${facts.name} to the trash of Google Drive, which Google empties after 30 days`,
        fields: [
          { label: 'Type', value: facts.mimeType },
          ...(facts.isShared ? [SHARED_FIELD] : []),
        ],
        approveLabel: 'Move to the trash',
      };
    },
    attempt: async (plan, line) => {
      const reply = await line.ask({
        url: toFileURL(plan.googleID),
        method: 'PATCH',
        query: { fields: FILE_FIELDS, supportsAllDrives: 'true' },
        json: { trashed: true },
      });

      if (reply.kind === 'refused') {
        throw toRefusedError(reply);
      }

      const moved = getWrittenFile(reply);

      if (moved.googleID !== plan.googleID || !moved.facts.isTrashed) {
        throw new Error("Google didn't say that the file is in the trash.");
      }

      return moved;
    },
    readLanded: 'ask',
    record: async (tx, asked, moved) => ({
      accountID: asked.accountID,
      fileID: await writeSeenFile(tx, asked.accountID, moved),
      isTrashed: true as const,
    }),
  });
}
