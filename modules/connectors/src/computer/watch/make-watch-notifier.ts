import { createShortID } from '@heynixie/db/database';
import type { Definitions, Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import { conversationTaskID } from '@heynixie/tasks/task';
import { ignoreRejection } from '@zgeoff/std';
import { watchChangedCodec } from './watch-changed-codec';

// A hand-back replaces the desktop stream even while the viewer stays on the same page.
export const watchCloseGraceMs = 2000;

interface WatchNotifierOptions {
  readonly log: Log;
  readonly definitions: () => Definitions;
  readonly logger: Logger;
}

// Keep changes in socket order even if a viewer closes the tab before the first write commits.
export function makeWatchNotifier(options: WatchNotifierOptions) {
  let pending = Promise.resolve();
  let closing: AbortController | null = null;

  const close = async (handBack: Promise<void>, signal: AbortSignal): Promise<void> => {
    await handBack;

    if (signal.aborted) {
      return;
    }

    await options.log.writer.clock.sleep(watchCloseGraceMs, signal);

    if (!signal.aborted) {
      closing = null;
      pending = writeChange(options, pending, false);
    }
  };

  return {
    onWatchChange: (isWatched: boolean, handBack?: Promise<void>) => {
      if (!isWatched && handBack !== undefined) {
        closing = new AbortController();

        ignoreRejection(
          close(handBack, closing.signal),
          'a change that could not be written is logged',
        );
      } else if (closing === null) {
        pending = writeChange(options, pending, isWatched);
      } else {
        closing.abort();

        closing = null;
      }
    },
    stop: () => {
      if (closing !== null) {
        closing.abort();

        closing = null;
        pending = writeChange(options, pending, false);
      }

      return pending;
    },
  };
}

async function writeChange(
  options: WatchNotifierOptions,
  pending: Promise<void>,
  isWatched: boolean,
): Promise<void> {
  await pending;

  try {
    await writeRecords(options.log, [
      {
        kind: watchChangedCodec.kind,
        thread: conversationTaskID,
        definitions: options.definitions(),
        payload: watchChangedCodec.encode({ shortID: createShortID(), isWatched }),
      },
    ]);
  } catch (error) {
    options.logger('computer.watch_notice_failed', { reason: String(error) }, 'warn');
  }
}
