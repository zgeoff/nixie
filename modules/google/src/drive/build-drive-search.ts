import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import { pageToken } from '../sends/page-token.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { cutShown } from '../words/cut-shown.ts';
import { buildSearchQuery } from './build-search-query.ts';
import { FILES_URL, FILE_FIELDS } from './constants.ts';
import { fileID } from './file-id.ts';
import { parseDriveFile } from './parse-drive-file.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { FILE_TYPES, pickFileType } from './pick-file-type.ts';
import type { DriveFile } from './types.ts';
import { writeSeenFile } from './write-seen-file.ts';

const USUAL_FILES = 20;

const searchInput = z
  .strictObject({
    accountID: accountIDInput,
    query: z
      .string()
      .min(1)
      .max(500)
      .exactOptional()
      .describe(
        'Words to find in the names and the content, such as lease agreement. Leave it out to list a folder.',
      ),
    folderID: fileID
      .exactOptional()
      .describe(
        'The folder to look in, as the fileID that an earlier search returned. It finds only what is right inside it. Leave it out to look everywhere.',
      ),
    limit: z
      .int()
      .min(1)
      .max(100)
      .exactOptional()
      .describe('The most files to return, from 1 to 100. Leave it out for 20.'),
    after: pageToken
      .exactOptional()
      .describe(
        'The next value of an earlier call, to go on from there. Give every other field the same value as in that call, and accountID too. Leave it out for the first files.',
      ),
  })
  .refine((input) => input.query !== undefined || input.folderID !== undefined, {
    path: ['query'],
    error: 'give query, folderID or both',
  });

const shownFile = z.object({
  fileID,
  name: field.outsideText(),
  type: z.enum(FILE_TYPES),
  bytes: z.int().nullable(),
  modifiedAt: z.string().nullable(),
});

const searchOutput = z.object({
  accountID: accountIDSchema,
  files: z.array(shownFile),
  next: pageToken.nullable(),
});

const filePage = z.object({
  files: z.array(z.unknown()).default([]),
  nextPageToken: pageToken.optional(),
});

export function buildDriveSearch(deps: ServiceDeps) {
  return buildGoogleRead(deps, {
    toolName: 'drive_search',
    description:
      "Finds files and folders in {{ owner.name }}'s Google Drive by their names and content, or lists what a folder holds, each with its fileID, name, type, size and time of change. Use it to find the fileID that the other drive tools take. The latest changed come first. With a query, each page holds the next best matches. It leaves out the trash. When next is not null, call again with it as after to see more, even when files is empty.",
    input: searchInput,
    output: searchOutput,
    permission: 'drive',
    pickItemID: (input) => input.folderID ?? null,
    describe: (input, item) => ({
      sentence: 'Search Google Drive',
      fields: [
        ...(input.query === undefined ? [] : [{ label: 'Words', value: input.query }]),
        ...(item === null ? [] : [{ label: 'Folder', value: parseFileFacts(item).facts.name }]),
      ],
    }),
    read: async (asked, line) => {
      const input = asked.input;

      const reply = await line.ask({
        url: FILES_URL,
        query: {
          // oxlint-disable-next-line id-length -- the name that Google gives the parameter
          q: buildSearchQuery({ words: input.query, folder: asked.item?.googleID }),

          // Without these, Google leaves out the shared drives that you never opened.
          corpora: 'allDrives',
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
          pageSize: String(input.limit ?? USUAL_FILES),
          fields: `nextPageToken,files(${FILE_FIELDS})`,

          // Google refuses to order a search of the content, and gives the best matches first.
          ...(input.query === undefined ? { orderBy: 'modifiedTime desc' } : {}),
          ...(input.after === undefined ? {} : { pageToken: input.after }),
        },
      });

      if (reply.kind === 'refused') {
        throw toRefusedError(reply);
      }

      const page = filePage.parse(reply.body);

      return {
        files: page.files.flatMap((one) => parseDriveFile(one) ?? []).toSorted(compareLatest),
        next: page.nextPageToken ?? null,
      };
    },
    record: async (tx, asked, found) => {
      const files: z.infer<typeof searchOutput>['files'] = [];

      for (const file of found.files) {
        files.push({
          fileID: await writeSeenFile(tx, asked.accountID, file),
          name: cutShown(file.facts.name),
          type: pickFileType(file.facts.mimeType),
          bytes: file.bytes,
          modifiedAt: file.modifiedAt,
        });
      }

      return done({ accountID: asked.accountID, files, next: found.next });
    },
  });
}

function compareLatest(left: DriveFile, right: DriveFile): number {
  return (right.modifiedAt ?? '').localeCompare(left.modifiedAt ?? '');
}
