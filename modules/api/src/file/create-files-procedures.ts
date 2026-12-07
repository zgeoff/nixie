import { readImageEntry } from '@heynixie/connectors/image';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { imageLimits } from '@heynixie/contract';
import { readTaskNames } from '@heynixie/tasks/task';
import { requireCaller } from '../memory/require-caller';
import type { APIContext, StoredFileEntry } from '../types';
import { apiImplementer } from '../utils/api-implementer';

const inlineTypes: readonly string[] = imageLimits.mediaTypes;
const pageSize = 30;

export function createFilesProcedures(context: APIContext) {
  return {
    read: apiImplementer.files.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const stored = await context.files?.readEntry(options.input.file);

      const entry: StoredFileEntry = stored ?? { kind: 'missing' };

      if (entry.kind === 'missing') {
        const image = await readImageEntry(context.log, options.input.file);

        if (image.kind === 'missing') {
          throw options.errors.FILE_NOT_FOUND();
        }

        if (image.kind === 'forgotten') {
          throw options.errors.FILE_FORGOTTEN();
        }

        return new File([image.bytes], `${image.row.image_id}.png`, { type: image.row.media_type });
      }

      const bytes = entry.kind === 'ok' ? await context.files?.readBytes(entry.row) : undefined;

      if (entry.kind !== 'ok' || bytes === undefined) {
        throw options.errors.FILE_FORGOTTEN();
      }

      // The program wrote the bytes and the session's origin loads them, so only the image types
      // that nixie sniffed from the bytes keep their type.
      const type = inlineTypes.includes(entry.row.mediaType)
        ? entry.row.mediaType
        : 'application/octet-stream';

      return new File([bytes], entry.name, { type });
    }),

    list: apiImplementer.files.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const listed = await context.files?.list({
        cursor: options.input.cursor,
        kind: options.input.kind,
        limit: pageSize,
      });

      const page = listed ?? { files: [], nextCursor: null };

      const names = await readTaskNames(context);

      return {
        nextCursor: page.nextCursor,
        files: page.files.map((file) => ({
          file: file.file,
          name: file.name,
          bytes: file.bytes,
          mediaType: file.mediaType,
          recordedAt: file.recordedAt,
          thread: file.thread,
          sequence: file.sequence,
          position: file.position,
          isSent: file.isSent,
          runFileCount: file.runFileCount,
          taskID: file.thread === 'conversation' ? null : file.thread,
          taskName: file.thread === 'conversation' ? null : (names.get(file.thread) ?? file.thread),
        })),
      };
    }),
  };
}
