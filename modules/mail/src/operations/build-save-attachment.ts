import type { Files, StagedFile } from '@heynixie/files';
import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MAIL_SUBJECT_TYPE } from '../constants.ts';
import { readHasMailbox } from '../state/read-mailbox.ts';
import { readMail } from '../state/read-mails.ts';
import type { MailScope } from '../types.ts';
import { mailIDInput } from './build-read-mail.ts';
import { describeMailRefusal, mailRefusal, refuseMail } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';

const saveInput = z.strictObject({
  mailID: mailIDInput,
  number: z
    .int()
    .min(1)
    .describe('The number of the attachment, as mail_read lists it, such as 1.'),
});

const saveOutput = z.object({
  fileID: field.file(),
  name: field.outsideText(),
  bytes: z.int(),
  mediaType: z.string(),
});

type Prepared =
  | { readonly kind: 'staged'; readonly staged: StagedFile }
  | { readonly kind: 'unknown-mail' | 'no-attachment' | 'not-kept' };

// Gives the calling thread a file of its own with the bytes of an attachment, which stays after the mail goes.
export function buildSaveAttachment(
  files: Pick<Files, 'readOwn' | 'stage' | 'save'>,
): Operation<
  MailScope,
  z.output<typeof saveInput>,
  z.output<typeof saveOutput>,
  MailRefusal,
  Prepared
> {
  return {
    description:
      'Saves one attachment of a mail in your own mailbox as a file, and returns its file ID, name, size and type. Use it to work on an attachment, to show it to {{ owner.name }}, or to send it on in the files of mail_send or mail_reply. nixie keeps the first 25 MiB of attachments of each mail, and refuses one past that.',
    input: saveInput,
    output: saveOutput,
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    isOffered: readHasMailbox,
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Save an attachment of a mail as a file', fields: [] }),
    prepare: async (input, context): Promise<Prepared> => {
      const mail = await context.read((tx) => readMail(tx, input.mailID));

      if (mail === null) {
        return { kind: 'unknown-mail' };
      }

      const attachment = mail.words.attachments[input.number - 1];

      if (attachment === undefined) {
        return { kind: 'no-attachment' };
      }

      const read =
        attachment.fileID === null ? null : await files.readOwn(context, attachment.fileID);

      if (read?.kind !== 'read') {
        return { kind: 'not-kept' };
      }

      const staged = await files.stage(
        { name: attachment.name, mediaType: attachment.mediaType, bytes: read.bytes },
        context,
      );

      return { kind: 'staged', staged };
    },
    apply: async (tx, input, prepared) => {
      if (prepared.kind !== 'staged') {
        return refuseMail(prepared.kind);
      }

      // It can have been forgotten since prepare read it.
      const mail = await readMail(tx, input.mailID);

      if (mail === null) {
        return refuseMail('unknown-mail');
      }

      const saved = await files.save(tx.wired, prepared.staged, {
        madeWith: { type: MAIL_SUBJECT_TYPE, id: mail.row.mail_id },
      });

      return done({
        fileID: saved.id,
        name: saved.name,
        bytes: saved.bytes,
        mediaType: saved.mediaType,
      });
    },
  };
}
