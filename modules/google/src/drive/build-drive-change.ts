import { SendRefusedError, field } from '@heynixie/kernel';
import { toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { addMark } from '../sends/add-mark.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import { MARKS_KEY } from '../sends/constants.ts';
import { describeChangeRefusal } from '../sends/describe-change-refusal.ts';
import { hasMark } from '../sends/has-mark.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildUploadBody } from './build-upload-body.ts';
import {
  CHANGE_EFFECT,
  DOC_TYPE,
  FILE_FIELDS,
  MOST_MARKS_CHARS,
  SETTLES_WITHIN_MS,
  UPLOAD_LIMIT_MS,
  UPLOAD_URL,
} from './constants.ts';
import { FILE_FIELD_INPUTS } from './file-field-inputs.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { getWrittenFile } from './get-written-file.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { pickChangeRefusal } from './pick-change-refusal.ts';
import { readFile } from './read-file.ts';
import { toFileURL } from './to-file-url.ts';
import { writeSeenFile } from './write-seen-file.ts';

// null keeps the name. It leaves the input here, so the rules judge it as a name left out.
const changeInput = z
  .strictObject({
    accountID: accountIDInput,
    fileID: fileIDInput,
    name: FILE_FIELD_INPUTS.name
      .nullable()
      .exactOptional()
      .describe('A new name for the file, such as Trip plan. Leave it out to keep the name.'),
    text: FILE_FIELD_INPUTS.text.describe(
      'The whole new content, which replaces all of the old: Markdown for a Google Doc, and plain text for a text file.',
    ),
  })
  .transform((input) => toExactOptional({ ...input, name: input.name ?? undefined }));

const changeOutput = z.object({
  accountID: accountIDSchema,
  fileID,
  link: field.outsideText().nullable(),

  // Something to tell about the change, or null.
  note: z.string().nullable(),
});

const changePlan = z.object({
  googleID: z.string(),
  isShared: z.boolean(),
  name: z.string().exactOptional(),
  text: z.string(),
});

const SHARED_CHANGE_EFFECT = 'google.drive-change-shared';

const SHARED_MEANWHILE =
  'Somebody shared this file while nixie changed it, so everyone who can read it may see the new text.';

export function buildDriveChange(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_change',
    description:
      "Replaces the whole content of a Google Doc or a private text file in {{ owner.name }}'s Google Drive, can rename it, and returns its link when available. Read the file with drive_read before replacing it, because the new text replaces everything. To change passages in a Google Doc, use drive_edit_doc. To edit a Google Sheet, use drive_edit_sheet. Files in the trash can't be changed. When note is not null, tell {{ owner.name }} what it says.",
    input: changeInput,
    content: ['name', 'text'],
    output: changeOutput,
    effects: [CHANGE_EFFECT, SHARED_CHANGE_EFFECT],
    permission: 'drive',
    pickItemID: (input) => input.fileID,
    planSchema: changePlan,
    sentence: 'Replace the content of a file in Google Drive',
    planChange: (asked) => {
      const kept = parseFileFacts(asked.item);
      const isShared = kept.facts.isShared;
      const refusal = pickChangeRefusal(kept.facts, isShared);
      const name = asked.input.name;

      return refusal === null
        ? {
            kind: 'planned',
            plan: {
              googleID: kept.googleID,
              isShared,
              ...(name === undefined ? {} : { name }),
              text: asked.input.text,
            },
            destinations: [],
            effect: isShared ? SHARED_CHANGE_EFFECT : CHANGE_EFFECT,
            undoable: true,
          }
        : { kind: 'refused', refusal };
    },
    describe: (asked, planned) => ({
      sentence: `Replace the content of ${parseFileFacts(asked.item).facts.name}`,
      fields: [
        ...(planned.plan.isShared ? [{ label: 'Shared', value: 'Others can read this file' }] : []),
        ...(planned.plan.name === undefined
          ? []
          : [
              {
                label: 'New name',
                value: planned.plan.name,
                edit: { kind: 'text' as const, path: ['name'] },
              },
            ]),
        {
          label: 'Text',
          value: planned.plan.text,
          edit: { kind: 'text', path: ['text'] },
        },
      ],
      approveLabel: 'Replace the content',
    }),
    attempt: async (plan, line) => {
      // Google takes no condition on an upload, so nothing closes the gap between this look and it.
      const file = await readFile(line, plan.googleID);

      // An earlier try of this send went through.
      if (hasMark(file.marks, line.mark)) {
        return file;
      }

      const refusal = pickChangeRefusal(file.facts, plan.isShared);

      if (refusal !== null) {
        throw new SendRefusedError(describeChangeRefusal(refusal, deps.ownerName), {
          changed: 'nothing',
        });
      }

      const reply = await line.ask({
        url: toFileURL(plan.googleID, UPLOAD_URL),
        method: 'PATCH',
        query: { uploadType: 'multipart', fields: FILE_FIELDS, supportsAllDrives: 'true' },
        body: buildUploadBody(
          {
            metadata: {
              ...(plan.name === undefined ? {} : { name: plan.name }),
              appProperties: { [MARKS_KEY]: addMark(file.marks, line.mark, MOST_MARKS_CHARS) },
            },
            mimeType: file.facts.mimeType === DOC_TYPE ? 'text/markdown' : file.facts.mimeType,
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
    readLanded: async (plan, line) => {
      const file = await readFile(line, plan.googleID);

      return hasMark(file.marks, line.mark) ? file : null;
    },
    record: async (tx, asked, changed) => ({
      accountID: asked.accountID,
      fileID: await writeSeenFile(tx, asked.accountID, changed),
      link: changed.link,
      note: !asked.plan.isShared && changed.facts.isShared ? SHARED_MEANWHILE : null,
    }),
  });
}
