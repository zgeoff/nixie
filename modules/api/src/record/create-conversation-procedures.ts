// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { readRecordForgetPreview } from '@heynixie/memory';
import { readOwnerImage } from '@heynixie/tasks/inbox';
import { readForgetBackupState } from '../forget/read-forget-backup-state';
import { writeOwnerMessage } from '../kept/write-owner-message';
import { requireCaller } from '../memory/require-caller';
import { readOwnerAudioFiles } from '../owner/read-owner-audio-files';
import { readOwnerImages } from '../owner/read-owner-images';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { probeForgettableRecord } from '../utils/probe-forgettable-record';
import { readRecordForgetProgress } from './read-record-forget-progress';
import { readThreadPage } from './read-thread-page';
import { writeConversationRetry } from './write-conversation-retry';
import { writeRecordForget } from './write-record-forget';

export function createConversationProcedures(context: APIContext) {
  return {
    read: apiImplementer.conversation.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const page = await readThreadPage(context, options.input);

      if (page === null) {
        throw options.errors.THREAD_NOT_FOUND();
      }

      return { ...page, records: [...page.records] };
    }),

    send: createSendProcedure(context),

    readImage: createReadImageProcedure(context),

    previewForget: apiImplementer.conversation.previewForget.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      if (!(await probeForgettableRecord(context.log.writer.db, options.input))) {
        throw options.errors.RECORD_NOT_FOUND();
      }

      const preview = await readRecordForgetPreview(context.log, options.input);
      const linking = await context.readNotebook?.()?.readLinkingNotes(options.input.sequence);

      const notes = linking ?? [];

      return {
        momentCount: preview.momentCount,
        memoryItems: [...preview.memoryItems],
        notes: [...notes],
      };
    }),

    forget: apiImplementer.conversation.forget.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writeRecordForget(context, caller, options.input);

      if (result.status !== 'forgotten') {
        throw {
          action_not_finished: options.errors.ACTION_NOT_FINISHED,
          not_found: options.errors.RECORD_NOT_FOUND,
          reused: options.errors.CLIENT_ACTION_ID_REUSED,
          unauthorized: options.errors.UNAUTHORIZED,
        }[result.status]();
      }

      const progress = await readRecordForgetProgress(context, options.input.sequence);

      return {
        forgottenAt: new Date(result.forgottenAt),
        backup: await readForgetBackupState(context, progress),
      };
    }),

    retry: apiImplementer.conversation.retry.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      const result = await writeConversationRetry(context, caller, options.input);

      if (result.status !== 'retried') {
        throw {
          nothing_to_retry: options.errors.NOTHING_TO_RETRY,
          reused: options.errors.CLIENT_ACTION_ID_REUSED,
          unauthorized: options.errors.UNAUTHORIZED,
        }[result.status]();
      }

      return { retriedAt: new Date(result.retriedAt) };
    }),
  };
}

function createSendProcedure(context: APIContext) {
  return apiImplementer.conversation.send.handler(async (options) => {
    const caller = await requireCaller(
      context,
      options.context.sessionToken,
      options.errors.UNAUTHORIZED,
    );

    const images = await readOwnerImages(options.input.images ?? []);

    if (images.status === 'refused') {
      throw options.errors.IMAGE_REFUSED({
        data: { position: images.position, reason: images.reason },
      });
    }

    const audio = await readOwnerAudio(context, options.input.audio ?? []);

    if (audio.status === 'refused') {
      throw options.errors.AUDIO_REFUSED({
        data: { position: audio.position, reason: audio.reason },
      });
    }

    const result = await writeOwnerMessage(context, caller, {
      ...options.input,
      images: images.images,
      audio: audio.audio,
    });

    if (result.status !== 'written') {
      throw {
        thread_not_found: options.errors.THREAD_NOT_FOUND,
        reused: options.errors.CLIENT_ACTION_ID_REUSED,
        unauthorized: options.errors.UNAUTHORIZED,
      }[result.status]();
    }

    return { duplicate: result.duplicate, sequence: result.sequence };
  });
}

// A deployment with the listen feature off takes no audio, because no tool would hear it.
function readOwnerAudio(context: APIContext, files: readonly File[]) {
  if (files.length > 0 && !context.features.includes('listen')) {
    return Promise.resolve({ status: 'refused', reason: 'unsupported_type', position: 0 } as const);
  }

  return readOwnerAudioFiles(files);
}

function createReadImageProcedure(context: APIContext) {
  return apiImplementer.conversation.readImage.handler(async (options) => {
    await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

    const image = await readOwnerImage(context.log, options.input);

    if (image === null) {
      throw options.errors.IMAGE_NOT_FOUND();
    }

    return new File([image.bytes], `image-${options.input.position + 1}`, {
      type: image.mediaType,
    });
  });
}
