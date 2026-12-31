import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { OrdinaryOptions, createOrdinaryThreads } from '@heynixie/conversation';
import { formatReminderArrival } from '@heynixie/reminders';
import type { ReminderAddressing } from '@heynixie/reminders';
import type { TriggerTargets } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { buildNixieTriggerTargets } from './build-nixie-trigger-targets.ts';
import type { TriggerNeeds } from './build-nixie-trigger-targets.ts';

interface TimedInputPorts {
  readonly reminderAddressing: ReminderAddressing;
  readonly triggerTargets: TriggerTargets;
}

export function buildNixieTimedInput(
  options: Pick<OrdinaryOptions, 'userID'>,
  findOrdinary: () => ReturnType<typeof createOrdinaryThreads> | undefined,
  needs: TriggerNeeds,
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
    triggerTargets: buildNixieTriggerTargets(
      options.userID,
      readOrdinary,
      needs,
      CONVERSATION_THREAD_ID,
    ),
  };
}
