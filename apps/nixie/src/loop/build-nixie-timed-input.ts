import type { OrdinaryOptions, createOrdinaryThreads } from '@heynixie/conversation';
import { formatReminderArrival } from '@heynixie/reminders';
import type { ReminderAddressing } from '@heynixie/reminders';
import type { TriggerTargets } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { CONVERSATION_TRIGGERS } from './constants.ts';

interface TimedInputPorts {
  readonly reminderAddressing: ReminderAddressing;
  readonly triggerTargets: TriggerTargets;
}

export function buildNixieTimedInput(
  options: Pick<OrdinaryOptions, 'userID'>,
  findOrdinary: () => ReturnType<typeof createOrdinaryThreads> | undefined,
): TimedInputPorts {
  const readOrdinary = () => {
    const ordinary = findOrdinary();

    invariant(ordinary !== undefined, 'timed delivery requires ordinary conversation');

    return ordinary;
  };

  return {
    reminderAddressing: {
      threadSubjectType: 'conversation.thread',
      readThreadUnavailable: async (wired, threadID) => {
        const hasThread = await readOrdinary().readHasThread(wired, threadID);

        return hasThread ? null : 'The thread is unavailable. Choose a thread from threads_list.';
      },
      deliver: async (wired, input) => {
        const { value, ...delivery } = input;

        await readOrdinary().writeDueNote(wired, {
          ...delivery,
          text: formatReminderArrival(value),
        });
      },
      writeHeldNotice: (wired, notice) =>
        readOrdinary().writeTimedNotice(wired, {
          key: `reminder-held/${notice.key}`,
          text: `The reminder is held. ${notice.reason}`,
        }),
    },
    triggerTargets: {
      threadSubjectType: 'conversation.thread',
      readClientInbox: async (wired, request) => {
        if (request.action.actor.id !== options.userID) {
          return {
            kind: 'refused',
            reason: 'Leave out the thread ID to hear this trigger in your own thread.',
          };
        }

        const inboxID = await readOrdinary().readTriggerInbox(wired, request.threadID);

        return inboxID === null
          ? {
              kind: 'refused',
              reason: 'Name an open thread with an available agent to hear the trigger.',
            }
          : { kind: 'found', inboxID };
      },
      readHearers: async (wired, wait) => {
        const participant = CONVERSATION_TRIGGERS.includes(wait.on)
          ? await readOrdinary().readParticipation(wired, wait.inboxID, 'historical')
          : null;

        return participant === null
          ? [wait.inboxID]
          : readOrdinary().readActiveInboxIDs(wired, participant.threadID);
      },
      readPublicThreadID: async (wired, inboxID) => {
        const participant = await readOrdinary().readParticipation(wired, inboxID, 'historical');

        return participant?.threadID ?? null;
      },
    },
  };
}
