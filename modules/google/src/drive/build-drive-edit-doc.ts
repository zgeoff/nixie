import { z } from 'zod';
import { APIS_ORIGIN, DOCS_ORIGIN } from '../constants.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { checkSheetOrDoc } from './check-sheet-or-doc.ts';
import { DOC_TYPE } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { readFile } from './read-file.ts';
import { writeDocPassages } from './write-doc-passages.ts';
import { writeSeenFile } from './write-seen-file.ts';

const EFFECT = 'google.drive-edit-doc';

const changes = z
  .array(
    z.strictObject({
      find: z
        .string()
        .min(1)
        .describe(
          'The exact plain text to find, including its case. Leave out Markdown formatting from drive_read.',
        ),
      replace: z
        .string()
        .describe(
          'The plain text to put in its place. Give an empty string to remove the passage.',
        ),
      all: z
        .boolean()
        .exactOptional()
        .describe(
          'Set this to true to change every match. Leave it out to require exactly one match.',
        ),
    }),
  )
  .min(1)
  .describe('The passages to change, in the order you want to make the changes.');

const input = z.strictObject({ accountID: accountIDInput, fileID: fileIDInput, changes });

const output = z.object({
  accountID: accountIDSchema,
  fileID,
  occurrencesChanged: z.array(z.int().nonnegative()),
});

const planSchema = z.object({ googleID: z.string(), changes });
const sentence = 'Change passages in a Google Doc';

export function buildDriveEditDoc(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_edit_doc',
    description:
      'Changes passages of a Google Doc in place and returns how many matches each change replaced. Use it for shared Docs too. To replace everything, use drive_change.',
    input,
    output,
    content: ['changes'],
    permission: 'drive',
    contacts: [APIS_ORIGIN, DOCS_ORIGIN],
    effects: [EFFECT],
    pickItemID: (askedInput) => askedInput.fileID,
    planSchema,
    sentence,
    planChange: (asked) => {
      const file = parseFileFacts(asked.item);

      return file.facts.isTrashed
        ? { kind: 'refused', refusal: { kind: 'trashed-file' } }
        : {
            kind: 'planned',
            plan: { googleID: file.googleID, changes: asked.input.changes },
            destinations: [],
            effect: EFFECT,
            undoable: true,
          };
    },
    describe: (asked, planned) => ({
      sentence: `Change passages in ${parseFileFacts(asked.item).facts.name}`,
      fields: planned.plan.changes.flatMap((change) => [
        { label: change.all === true ? 'Find every match for' : 'Find', value: change.find },
        { label: 'Replace with', value: change.replace },
      ]),
      approveLabel: 'Change the passages',
    }),
    attempt: async (plan, line) => {
      const file = await readFile(line, plan.googleID);

      checkSheetOrDoc(file, DOC_TYPE);

      return {
        file,
        occurrencesChanged: await writeDocPassages(line, plan.googleID, plan.changes),
      };
    },
    readLanded: 'ask',
    record: async (tx, asked, sent) => ({
      accountID: asked.accountID,
      fileID: await writeSeenFile(tx, asked.accountID, sent.file),
      occurrencesChanged: sent.occurrencesChanged,
    }),
  });
}
