import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import { describeChangeRefusal } from '../sends/describe-change-refusal.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { checkMyDriveFolder } from './check-my-drive-folder.ts';
import { FILE_FIELDS, TRASH_EFFECT } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { getWrittenFile } from './get-written-file.ts';
import { isSameTrashFile } from './is-same-trash-file.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { readFile } from './read-file.ts';
import { toFileURL } from './to-file-url.ts';
import { toTrashFile } from './to-trash-file.ts';
import { writeSeenFile } from './write-seen-file.ts';

const trashInput = z.strictObject({ accountID: accountIDInput, fileID: fileIDInput });
const trashOutput = z.object({ accountID: accountIDSchema, fileID, isTrashed: z.literal(true) });

const trashPlan = z.object({
  googleID: z.string(),
  version: z.string(),
  name: z.string(),
  mimeType: z.string(),
  folder: z.string(),
});

export function buildDriveTrash(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_trash',
    description:
      "Moves one file in {{ owner.name }}'s Google Drive to the trash, which Google empties after 30 days. Use it when {{ owner.name }} wants a file gone. A folder, a shared file, a file in a shared drive and one that this account doesn't own can't be moved.",
    input: trashInput,
    content: [],
    output: trashOutput,
    effects: [TRASH_EFFECT],
    permission: 'drive',
    pickItemID: (input) => input.fileID,
    planSchema: trashPlan,
    sentence: 'Move a file to the trash of Google Drive',
    planChange: (asked) => {
      const plan = toTrashFile(parseFileFacts(asked.item));

      return plan === null
        ? { kind: 'refused', refusal: { kind: 'untrashable-file' } }
        : {
            kind: 'planned',
            plan,
            destinations: [],
            effect: TRASH_EFFECT,
            undoable: false,
          };
    },
    describe: (_asked, planned) => ({
      sentence: `Move ${planned.plan.name} to the trash of Google Drive, which Google empties after 30 days`,
      fields: [
        { label: 'Type', value: planned.plan.mimeType },
        { label: 'Folder', value: planned.plan.folder },
        { label: 'Version', value: planned.plan.version },
      ],
      approveLabel: 'Move to the trash',
    }),
    attempt: async (plan, line) => {
      await checkMyDriveFolder(line, plan.folder);

      // The last look before the move is always at the file itself, because Google takes no condition
      // on the move.
      const file = await readFile(line, plan.googleID);

      const current = toTrashFile(file);

      if (current === null) {
        throw new SendRefusedError(
          describeChangeRefusal({ kind: 'untrashable-file' }, deps.ownerName),
          { changed: 'nothing' },
        );
      }

      if (!isSameTrashFile(plan, current)) {
        throw new SendRefusedError(
          'The file changed since the request, so nixie moved nothing. Find it again with drive_search, then ask again.',
          { changed: 'nothing' },
        );
      }

      const reply = await line.ask({
        url: toFileURL(plan.googleID),
        method: 'PATCH',
        query: { fields: FILE_FIELDS },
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
