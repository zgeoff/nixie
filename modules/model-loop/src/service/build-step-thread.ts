import type { RequestVerdict, Thread, ThreadMessage } from '@heynixie/agent';
import type { Scope } from '@heynixie/kernel';
import type { Message, Step } from '@heynixie/threads';
import { holdTools } from './hold-tools.ts';
import type { ModelThreadsOptions } from './types.ts';

export interface StepThreadParts {
  readonly system: string;
  readonly wordMessage: (message: Message, threadID: string) => Promise<ThreadMessage>;
}

// One thread of the threads service, as the loop reads and answers it.
export function buildStepThread<S extends Scope>(
  step: Step<S>,
  options: ModelThreadsOptions<S>,
  parts: StepThreadParts,
): Thread {
  const threadID = step.thread.id;
  const run = step.thread.run;

  const held = new Map<string, Message>();

  const word = (messages: readonly Message[]) =>
    Promise.all(messages.map((message) => parts.wordMessage(message, threadID)));

  const idleWake = options.idleWake;
  const turnEnded = options.turnEnded;
  const requestEnded = options.requestEnded;

  return {
    system: parts.system,

    // Work with a run ends by itself and has a limit. A thread without one is there for good, so it
    // keeps trying, and is told when its transcript is nearly full.
    ...(run === null
      ? { hasHeadsUp: true, keepsRetrying: true, requestLimit: null }
      : { scopeID: run.id }),
    ...(idleWake === undefined ? {} : { idleWake, canEndSilently: true }),
    threadID,
    capability: { ...holdTools(step, '').capability, cause: step.capability.cause },
    receiptType: 'threads.message',
    inbox: {
      read: async () => {
        const unread = await step.unread();

        for (const message of unread) {
          held.set(message.id, message);
        }

        return word(unread);
      },
      readPast: async (afterMessageID, limit) => {
        const past = await step.readPast(afterMessageID, limit);

        return word(past);
      },
      take: (wired, messageIDs) => {
        const taken = messageIDs.flatMap((id) => held.get(id) ?? []);

        return step.within(wired, (tx) => tx.take(taken));
      },
    },

    // The loop reads such a thread through its inbox alone.
    read: () =>
      Promise.resolve({ kind: 'unavailable', reason: 'the threads service keeps this thread' }),
    deliver: async (wired, reply) => {
      const receipt = await step.within(wired, async (tx) => {
        const copies = await options.replied?.(tx, {
          threadID,
          run,
          key: reply.key,
          text: reply.text,
          isFinal: reply.final,
        });

        return tx.say({ text: reply.text, files: [], copies: copies ?? [] });
      });

      return { kind: 'accepted', receipt };
    },
    ...(turnEnded === undefined
      ? {}
      : {
          // A turn of an earlier run ends here too. Whoever ended that run has had its say.
          turnEnded: async (wired, end) => {
            if (end.scopeID === run?.id) {
              await step.within(wired, (tx) =>
                turnEnded(tx, { threadID, run, turnID: end.turnID, outcome: end.outcome }),
              );
            }
          },
        }),
    ...(requestEnded === undefined
      ? {}
      : {
          requestEnded: (wired, end) => {
            const { scopeID, ...rest } = end;

            return scopeID === run?.id
              ? step.within(wired, (tx) => requestEnded(tx, { ...rest, threadID, run }))
              : Promise.resolve<RequestVerdict>('limit');
          },
        }),
  };
}
