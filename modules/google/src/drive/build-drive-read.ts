import type { Files, StagedFile } from '@heynixie/files';
import { SendRefusedError, done, field } from '@heynixie/kernel';
import { decodeCharset, parseContentType } from '@heynixie/mail-text';
import { collectTextParts } from '@heynixie/page-text';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { z } from 'zod';
import { MOST_FILE_BYTES } from '../gmail/constants.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import type { ReadLine } from '../sends/build-google-read.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { cutShown } from '../words/cut-shown.ts';
import { FILE_SUBJECT_TYPE } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { makeReadVersions } from './make-read-versions.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { PICTURE_TYPES, pickContentRequest } from './pick-content-request.ts';
import type { ContentRequest } from './pick-content-request.ts';
import { FILE_TYPES, pickFileType } from './pick-file-type.ts';
import { readFile } from './read-file.ts';
import { toFileURL } from './to-file-url.ts';
import type { DriveFile } from './types.ts';
import { writeSeenFile } from './write-seen-file.ts';

const readInput = z.strictObject({
  accountID: accountIDInput,
  fileID: fileIDInput,
  part: z
    .int()
    .min(1)
    .exactOptional()
    .describe('The part of a long text to read, from 1 to parts. Leave it out for the first.'),
  version: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The version that an earlier part returned, to read on in the same text. Leave it out for the version that you last read, or for the newest one with part 1.',
    ),
});

const readOutput = z.object({
  accountID: accountIDSchema,
  fileID,
  name: field.outsideText(),
  type: z.enum(FILE_TYPES),
  bytes: z.int().nullable(),
  modifiedAt: z.string().nullable(),
  version: z.string(),

  text: field.outsideText().nullable(),
  part: z.int(),
  parts: z.int(),
  picture: field.file({ types: [...PICTURE_TYPES], isShown: true }).nullable(),
  file: field.file().nullable(),
  unsupported: z.boolean(),
});

type FoundContent =
  | { readonly kind: 'text'; readonly text: string; readonly part: number; readonly parts: number }
  | { readonly kind: 'picture' | 'file'; readonly staged: StagedFile }
  | { readonly kind: 'unsupported' };

interface FoundFile {
  readonly file: DriveFile;
  readonly bytes: number | null;
  readonly content: FoundContent;
}

const PART_BYTES = 20_000;

const FILE_CHANGED =
  'The file changed since the part that you read before, so read it again from part 1.';

const TOO_BIG = 'The file holds more than 25 MiB, which is more than nixie reads.';

interface DriveReadDeps extends ServiceDeps {
  readonly files: Pick<Files, 'stage' | 'save'>;
}

export function buildDriveRead(deps: DriveReadDeps) {
  const versions = makeReadVersions();

  return buildGoogleRead<z.output<typeof readInput>, z.output<typeof readOutput>, FoundFile>(deps, {
    toolName: 'drive_read',
    description:
      "Reads a file in {{ owner.name }}'s Google Drive, in parts when it is long. A Google Doc comes back as Markdown, the first sheet of a Google Sheet as CSV, Google Slides as plain text, and a text or JSON file as it is. Use drive_read_sheet to read any sheet or range. For an image, picture holds its file ID in scripts. The file field holds the file ID for other downloadable files, such as PDFs. A folder or a Google file without an export supported here comes back with unsupported. To find a file, or see what a folder holds, use drive_search. A file over 25 MiB can't be read.",
    input: readInput,
    output: readOutput,
    permission: 'drive',
    pickItemID: (input) => input.fileID,
    describe: (_input, item) => ({
      sentence: 'Read a file in Google Drive',
      fields: item === null ? [] : [{ label: 'File', value: parseFileFacts(item).facts.name }],
    }),
    read: async (asked, line) => {
      const part = asked.input.part ?? 1;
      const threadID = pickThreadID(line);

      const file = await readFile(line, parseFileFacts(asked.item).googleID);

      // The first part starts anew, so it never minds which version was read before.
      const expected =
        asked.input.version ?? (part === 1 ? null : versions.findVersion(threadID, file.googleID));

      if (expected === null && part > 1) {
        throw new SendRefusedError(
          'nixie holds no version that you read of this file, so give the version of an earlier part, or read it again from part 1.',
          { changed: 'nothing' },
        );
      }

      if (expected !== null && expected !== file.version) {
        throw new SendRefusedError(FILE_CHANGED, { changed: 'nothing' });
      }

      const request = pickContentRequest(file.facts.mimeType);

      if (request.kind === 'unsupported') {
        return { file, bytes: file.bytes, content: { kind: 'unsupported' } };
      }

      if ((file.bytes ?? 0) > MOST_FILE_BYTES) {
        throw new SendRefusedError(TOO_BIG, { changed: 'nothing' });
      }

      const reply = await readContent(line, file.googleID, request);
      const latest = await readFile(line, file.googleID);

      // The words may be of another version than the one that nixie says they are.
      if (latest.version !== file.version) {
        throw new SendRefusedError('The file changed while nixie read it, so read it again.', {
          changed: 'nothing',
        });
      }

      const bytes = file.bytes ?? reply.bytes.byteLength;

      if (reply.bytes.byteLength > MOST_FILE_BYTES) {
        throw new SendRefusedError(TOO_BIG, { changed: 'nothing' });
      }

      if (request.kind === 'picture' || request.kind === 'file') {
        const staged = await deps.files.stage(
          { name: file.facts.name, mediaType: file.facts.mimeType, bytes: reply.bytes },
          line,
        );

        return { file, bytes, content: { kind: request.kind, staged } };
      }

      const charset = parseContentType(reply.type).parameters.get('charset') ?? 'utf8';

      // The text stays as the file holds it, because the assistant may write it back.
      const parts = collectTextParts(decodeCharset(reply.bytes, charset), PART_BYTES);
      const text = parts[part - 1];

      if (text === undefined) {
        throw new SendRefusedError(
          `The text has ${String(parts.length)} parts, and no part ${String(part)}.`,
          { changed: 'nothing' },
        );
      }

      versions.keepVersion(threadID, file.googleID, file.version);

      return { file, bytes, content: { kind: 'text', text, part, parts: parts.length } };
    },
    record: async (tx, asked, found) => {
      const file = found.file;
      const content = found.content;

      const id = await writeSeenFile(tx, asked.accountID, file);

      const saved =
        content.kind === 'picture' || content.kind === 'file'
          ? await deps.files.save(tx.wired, content.staged, {
              madeWith: { type: FILE_SUBJECT_TYPE, id },
            })
          : null;

      return done({
        accountID: asked.accountID,
        fileID: id,
        name: cutShown(file.facts.name),
        type: pickFileType(file.facts.mimeType),
        bytes: found.bytes,
        modifiedAt: file.modifiedAt,
        version: file.version,
        text: content.kind === 'text' ? content.text : null,
        part: content.kind === 'text' ? content.part : 1,
        parts: countParts(content),
        picture: content.kind === 'picture' ? (saved?.id ?? null) : null,
        file: content.kind === 'file' ? (saved?.id ?? null) : null,
        unsupported: content.kind === 'unsupported',
      });
    },
  });
}

// The thread that asked, or an empty text for a call from outside any.
function pickThreadID(line: Pick<ReadLine, 'action'>): string {
  return line.action.cause.find((one) => one.type === THREAD_SUBJECT_TYPE)?.id ?? '';
}

async function readContent(
  line: Pick<ReadLine, 'ask'>,
  googleID: string,
  request: Exclude<ContentRequest, { kind: 'unsupported' }>,
) {
  const url = toFileURL(googleID);

  const asked =
    request.kind === 'export'
      ? { url: `${url}/export`, query: { mimeType: request.mimeType } }
      : { url, query: { alt: 'media', supportsAllDrives: 'true' } };

  const reply = await line.ask(asked);

  if (reply.kind === 'refused') {
    throw toRefusedError(reply);
  }

  return reply;
}

function countParts(content: FoundContent): number {
  if (content.kind === 'text') {
    return content.parts;
  }

  return content.kind === 'unsupported' ? 0 : 1;
}
