import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie } from './types.ts';

interface AskedReminder {
  readonly note: string;

  // Until the reminder is due, which is also how long its question waits.
  readonly hours: number;
}

// The conversation asks for everything in one turn, because a turn takes most of the time that a part
// has. Every reminder it sets, and all it remembers, then waits for the user's answer.
export async function writeAskedReminders(
  nixie: Pick<StoryNixie, 'act' | 'queueAnswers' | 'runWorker'>,
  reminders: readonly AskedReminder[],
  others: NonNullable<ScriptedReply['toolUses']> = [],
): Promise<void> {
  await nixie.act('rules.change', {
    kind: 'write',
    body: { name: 'ask-first', ruling: 'ask', effects: ['reminders.set', 'memory.remember'] },
  });

  await nixie.act('conversation.post', { text: 'Do all that is on my list.' });

  nixie.queueAnswers(
    {
      toolUses: [
        ...reminders.map((reminder) => ({
          name: 'reminders_set',
          input: {
            threadID: 'conversation',
            name: 'Garden',
            note: reminder.note,
            when: { at: new Date(STORY_START_MS + reminder.hours * HOUR_MS).toISOString() },
          },
        })),
        ...others,
      ],
    },
    { text: 'I asked you.' },
  );

  await nixie.runWorker('threads.conversation-1');
}
