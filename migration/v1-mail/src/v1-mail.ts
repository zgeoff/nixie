import type { Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildFileImport, writeImportedBytes } from '@heynixie/files/import';
import type { ImportedFile } from '@heynixie/files/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import { MAIL_SUBJECT_TYPE } from '@heynixie/mail';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildMailRecords } from './build-mail-records.ts';
import { collectMailMismatches } from './collect-mail-mismatches.ts';
import { MAIL_FEATURE, WAIT_TABLES } from './constants.ts';
import { readAttachmentBytes } from './read-attachment-bytes.ts';
import { readStagedMail } from './read-staged-mail.ts';
import { readV1MailSource } from './read-v1-mail-source.ts';
import { resolveAttachmentType } from './resolve-attachment-type.ts';
import type { MailFile, V1Mail, V1MailSource } from './types.ts';
import { readWaitAccounts } from './waits/read-wait-accounts.ts';

// Imports the mail that v1's mailbox received and sent into the mail feature, and counts the waits that
// stay behind. The address and its token stay behind too, because v1 read them from the deployment's
// settings.
export function v1Mail(): FeatureImporter {
  return {
    name: MAIL_FEATURE,
    tables: ['mail_messages', ...WAIT_TABLES],
    check: readRefusals,
    historyReferences: readHistoryCopies,
    run: runMailImport,
    verify: readMismatches,
  };
}

// A source that lacks a table or a column, or holds a value v1 never wrote, is damaged. The detail
// names the column at most, because a value could be somebody's words.
async function readRefusals(source: V1Source): Promise<readonly Refusal[]> {
  try {
    const read = await readV1MailSource(source);

    for (const mail of read.mails) {
      await readAttachmentBytes(source, mail);
    }

    readWaitAccounts(source);

    return [];
  } catch (error) {
    const found = pickDamage(error);

    if (found === null) {
      throw error;
    }

    return [
      {
        code: 'source-damaged',
        detail: `v1's mail can't be read: ${found}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

function pickDamage(error: unknown): string | null {
  if (error instanceof z.ZodError) {
    const columns = error.issues.map((issue) => issue.path.join('.'));

    return `a value that v1 never wrote is in ${columns.join(', ')}`;
  }

  if (error instanceof SyntaxError) {
    return "a mail's words are no JSON";
  }

  return error instanceof Error && error.name === 'SQLiteError' ? error.message : null;
}

// Each v1 record about a mail holds a copy of its words, so a forget of the mail erases it too. A wake
// can hold several mails.
async function readHistoryCopies(
  source: V1Source,
): Promise<ReadonlyMap<number, readonly Reference[]>> {
  const read = await readV1MailSource(source);

  const copies = read.mails.flatMap((mail) =>
    mail.copies.map((sequence) => ({ sequence, reference: buildCopyReference(mail) })),
  );

  const bySequence = Map.groupBy(copies, (copy) => copy.sequence);

  return new Map(
    [...bySequence].map(([sequence, held]) => [sequence, held.map((copy) => copy.reference)]),
  );
}

function buildCopyReference(mail: V1Mail): Reference {
  return { role: 'copies', target: { type: MAIL_SUBJECT_TYPE, id: mail.mailID } };
}

async function runMailImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const read = await readV1MailSource(source);

  const waits = readWaitAccounts(source);
  const mailboxID = pickMailboxID(read.mails);
  let fileCount = 0;

  // One mail at a time, because each can hold 25 MiB of attachments.
  for (const mail of read.mails) {
    const contents = await readAttachmentBytes(source, mail);

    const files = contents.map((bytes) =>
      bytes === null ? null : { fileID: crypto.randomUUID(), bytes },
    );

    await writeMail(target, { mail, mailboxID, files });

    fileCount += files.filter((file) => file !== null).length;
  }

  return {
    counts: {
      'mail.received': read.mails.filter((mail) => mail.direction === 'in').length,
      'mail.sent': read.mails.filter((mail) => mail.direction === 'out').length,
      'mail.attachments': fileCount,
      'mail.waitsLeftBehind': waits.openCount,
    },
    accounted: {
      mail_messages: {
        kind: 'rows',
        imported: read.mails.length,
        skipped: read.forgottenCount + read.lostCount,
        pending: 0,
        unrepresentable: 0,
      },
      ...waits.accounted,
    },
    excluded: [...collectExcludedMail(read), ...waits.excluded],
    byHand:
      read.mails.length + read.forgottenCount + read.lostCount > 0
        ? [
            "Connect your mailbox on nixie's Mailbox page, with its address and its token. The import brings neither.",
          ]
        : [],
  };
}

// v1 had one mailbox and gave it no ID, so its first mail gives it one.
function pickMailboxID(mails: readonly V1Mail[]): string {
  return mails[0]?.mailID ?? '';
}

interface MailWrite {
  readonly mail: V1Mail;
  readonly mailboxID: string;
  readonly files: readonly (MailFile | null)[];
}

const FILE_PREFIX = 'fil';

async function writeMail(target: StagedStore, write: MailWrite): Promise<void> {
  const records = buildMailRecords(
    write.mail,
    {
      mailboxID: write.mailboxID,
      fileIDs: write.files.map((file) => file?.fileID ?? null),
      newID: () => crypto.randomUUID(),
    },
    target,
  );

  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: FILE_PREFIX,
      count: write.files.filter((file) => file !== null).length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const files = write.files.flatMap((file, position) =>
      file === null
        ? []
        : [
            {
              fileID: file.fileID,
              imported: buildAttachmentFile(
                { mail: write.mail, file, position, shortID: newShortID() },
                target,
              ),
            },
          ],
    );

    const imported = await importEvents(tx, log, [
      ...files.flatMap((file) => file.imported.records),
      ...records,
    ]);

    if (imported.kind === 'imported') {
      for (const file of files) {
        await writeImportedBytes(tx, file.fileID, file.imported.sealed);
      }
    }

    return imported;
  });

  if (result.kind === 'refused') {
    throw new Error(`the event log refused an imported mail (${result.reason}): ${result.detail}`);
  }
}

interface AttachmentFile {
  readonly mail: V1Mail;
  readonly file: MailFile;
  readonly position: number;
  readonly shortID: string;
}

function buildAttachmentFile(
  attachment: AttachmentFile,
  target: Pick<StagedStore, 'actors'>,
): ImportedFile {
  const mail = attachment.mail;
  const name = mail.attachments[attachment.position]?.name ?? '';

  return buildFileImport(
    {
      fileID: attachment.file.fileID,
      shortID: attachment.shortID,
      name,
      mediaType: resolveAttachmentType(name),
      content: attachment.file.bytes,
      feature: MAIL_FEATURE,
      threadIDs: [],

      // A working part of its mail, so the list of your files leaves it out.
      isListed: false,
      atMs: mail.keptAtMs,
      actorID: target.actors.systemID,
      references: [buildCopyReference(mail)],
    },
    () => crypto.randomUUID(),
  );
}

function collectExcludedMail(read: V1MailSource): ImportReport['excluded'] {
  return [
    { table: 'mail_messages', rows: read.forgottenCount, reason: 'a mail you forgot' },
    {
      table: 'mail_messages',
      rows: read.lostCount,
      reason: 'a mail whose words v1 no longer holds, because its key is gone',
    },
  ].filter((entry) => entry.rows > 0);
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const read = await readV1MailSource(source);

  const mailboxID = pickMailboxID(read.mails);
  const mismatches: Mismatch[] = [];

  for (const mail of read.mails) {
    const contents = await readAttachmentBytes(source, mail);
    const staged = await target.read((tx, log) => readStagedMail(tx, log, mail));

    const wanted = buildMailRecords(
      mail,
      { mailboxID, fileIDs: staged.files.map((file) => file?.fileID ?? null), newID: () => '' },
      target,
    );

    mismatches.push(...collectMailMismatches({ mail, wanted, contents, staged }));
  }

  return mismatches;
}
