import { waitForSettled } from '@heynixie/async';
import type { LogFields, Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import type {
  ConversationReset,
  ConversationResetOptions,
} from '../erasure/run-conversation-reset';
import { runConversationReset } from '../erasure/run-conversation-reset';
import type { Cleanup } from '../types';
import type { ServerReset, ServerResetOptions } from '../utils/run-server-reset';
import { runServerReset } from '../utils/run-server-reset';
import { makeStopWork } from './make-stop-work';

export interface ServerResetControl {
  readonly run: () => Promise<ServerReset>;
  readonly runConversations: () => Promise<ConversationReset>;

  readonly done: Promise<void>;

  readonly waitForSettled: () => Promise<void>;
}

export interface ServerResetControlOptions extends Omit<ServerResetOptions, 'stopWork'> {
  readonly work: Cleanup;

  // ends the computer's background move, which the work's stop leaves running
  readonly endComputerMove: () => Promise<void>;

  // removes the request bodies that the turn-input log holds, after the log's own reset
  readonly runTurnInputsReset: () => Promise<void>;

  // the conversation's handle on the erasure runner, which a reset of the conversations runs on
  readonly readConversationForget: () => ConversationResetOptions['forgetConversation'];

  readonly closeAPI: () => Promise<void>;

  readonly readStart: () => Promise<void>;
  readonly log: Logger;

  readonly onFailure: (error: unknown) => void;
}

interface PendingResets {
  full: Promise<ServerReset> | null;
  conversations: Promise<ConversationReset> | null;
}

export function buildServerReset(options: ServerResetControlOptions): ServerResetControl {
  const done = Promise.withResolvers<void>();
  const pending: PendingResets = { full: null, conversations: null };

  return {
    run: () => {
      if (pending.conversations !== null) {
        return Promise.reject(new Error('a reset of the conversations runs already'));
      }

      pending.full ??= runLoggedReset(options, {
        mode: 'full',
        run: async (resetOptions) => {
          const reset = await runServerReset(resetOptions);

          await options.runTurnInputsReset();

          return reset;
        },
        toFields: (reset) => ({
          lastSequence: reset.lastSequence,
          keptSessions: reset.keptSessions,
        }),
        onDone: done.resolve,
      });

      return pending.full;
    },
    runConversations: () => {
      if (pending.full !== null) {
        return Promise.reject(new Error('a full reset runs already'));
      }

      pending.conversations ??= runLoggedReset(options, {
        mode: 'conversations',
        run: (resetOptions) =>
          runConversationReset({
            context: resetOptions.context,
            log: resetOptions.log,
            forgetConversation: options.readConversationForget(),
          }),
        toFields: (reset) => ({
          lastSequence: reset.lastSequence,
          removedKeys: reset.removedKeys,
        }),
        onDone: done.resolve,
      });

      return pending.conversations;
    },
    done: done.promise,
    waitForSettled: async () => {
      await waitForSettled(pending.full ?? pending.conversations);
    },
  };
}

interface ResetRun<Reset> {
  readonly mode: 'full' | 'conversations';
  readonly run: (options: ServerResetOptions) => Promise<Reset>;
  readonly toFields: (reset: Reset) => LogFields;
  readonly onDone: () => void;
}

async function runLoggedReset<Reset>(
  options: ServerResetControlOptions,
  reset: ResetRun<Reset>,
): Promise<Reset> {
  options.log('reset.started', { mode: reset.mode });

  try {
    const finished = await runStoppedReset(options, reset.run);

    options.log('reset.finished', { mode: reset.mode, ...reset.toFields(finished) });
    reset.onDone();

    return finished;
  } catch (error) {
    options.log('reset.failed', { mode: reset.mode, ...toErrorFields(error) });
    options.onFailure(error);
    throw error;
  }
}

async function runStoppedReset<Reset>(
  options: ServerResetControlOptions,
  run: (options: ServerResetOptions) => Promise<Reset>,
): Promise<Reset> {
  options.work.abort();

  await waitForSettled(options.readStart());

  return run({
    ...options,
    stopWork: async () => {
      await makeStopWork(options)();

      await options.endComputerMove();
    },
  });
}
