import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildUploadBody } from './build-upload-body.ts';
import {
  CREATE_EFFECT,
  DOC_TYPE,
  FILE_FIELDS,
  MADE_KEY,
  SETTLES_WITHIN_MS,
  UPLOAD_LIMIT_MS,
  UPLOAD_URL,
} from './constants.ts';
import { FILE_FIELD_INPUTS } from './file-field-inputs.ts';
import { fileID } from './file-id.ts';
import { getWrittenFile } from './get-written-file.ts';
import { readMadeFile } from './read-made-file.ts';
import { writeSeenFile } from './write-seen-file.ts';

const createInput = z.strictObject({
  accountID: accountIDInput,
  name: FILE_FIELD_INPUTS.name.describe('The name of the file, such as Trip plan.'),
  text: FILE_FIELD_INPUTS.text.describe(
    'The whole content: Markdown for a Google Doc, and plain text for a text file.',
  ),
  as: z
    .enum(['google_doc', 'text'])
    .describe('google_doc turns the Markdown into a Google Doc, and text makes a plain text file.'),
});

const createOutput = z.object({
  accountID: accountIDSchema,
  fileID,
  link: field.outsideText().nullable(),
});

const createPlan = z.object({
  name: z.string(),
  text: z.string(),
  as: z.enum(['google_doc', 'text']),
});

const TYPE_WORDS = { google_doc: 'Google Doc', text: 'Text file' } as const;

export function buildDriveCreate(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_create',
    description:
      "Makes a Google Doc or a plain text file at the top of {{ owner.name }}'s Google Drive, shared with nobody, and returns its fileID and link. Use it when {{ owner.name }} wants something written down in Drive. You can't pick a folder. A second call with the same name makes a second file. Use drive_edit_doc to change passages or drive_change to replace the whole text.",
    input: createInput,
    content: ['name', 'text'],
    output: createOutput,
    effects: [CREATE_EFFECT],
    permission: 'drive',
    planSchema: createPlan,
    sentence: 'Make a file in Google Drive',
    planChange: (asked) => ({
      kind: 'planned',
      plan: { name: asked.input.name, text: asked.input.text, as: asked.input.as },
      destinations: [],
      effect: CREATE_EFFECT,
      undoable: true,
    }),
    describe: (_asked, planned) => ({
      sentence: `Make the file ${planned.plan.name} in Google Drive`,
      fields: [
        {
          label: 'Name',
          value: planned.plan.name,
          edit: { kind: 'text', path: ['name'] },
        },
        { label: 'Type', value: TYPE_WORDS[planned.plan.as] },
        {
          label: 'Text',
          value: planned.plan.text,
          edit: { kind: 'text', path: ['text'] },
        },
      ],
      approveLabel: 'Make the file',
    }),
    attempt: async (plan, line) => {
      const isDoc = plan.as === 'google_doc';

      const reply = await line.ask({
        url: UPLOAD_URL,
        method: 'POST',
        query: { uploadType: 'multipart', fields: FILE_FIELDS },
        body: buildUploadBody(
          {
            metadata: {
              name: plan.name,
              mimeType: isDoc ? DOC_TYPE : 'text/plain',
              appProperties: { [MADE_KEY]: line.mark },
            },
            mimeType: isDoc ? 'text/markdown' : 'text/plain',
            text: plan.text,
          },
          line.mark,
        ),
      });

      if (reply.kind === 'refused') {
        throw toRefusedError(reply);
      }

      return getWrittenFile(reply);
    },
    timeLimitMs: UPLOAD_LIMIT_MS,
    settlesWithinMs: SETTLES_WITHIN_MS,
    readLanded: (_plan, line) => readMadeFile(line),
    record: async (tx, asked, made) => ({
      accountID: asked.accountID,
      fileID: await writeSeenFile(tx, asked.accountID, made),
      link: made.link,
    }),
  });
}
