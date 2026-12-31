import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie } from './types.ts';

interface AskedSchedule {
  readonly message: string;

  // Until the thread opens, which is also how long its question waits.
  readonly hours: number;
}

// The conversation asks for everything in one turn, because a turn takes most of the time that a part
// has. Every thread it schedules, and all it remembers, then waits for the user's answer.
export async function writeAskedSchedules(
  nixie: Pick<StoryNixie, 'act' | 'queueAnswers' | 'runWorker'>,
  schedules: readonly AskedSchedule[],
  others: NonNullable<ScriptedReply['toolUses']> = [],
): Promise<void> {
  await nixie.act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask-first',
      ruling: 'ask',
      effects: ['conversation.schedule', 'memory.remember'],
    },
  });

  await nixie.act('conversation.post', { text: 'Do all that is on my list.' });

  nixie.queueAnswers(
    {
      toolUses: [
        ...schedules.map((schedule) => ({
          name: 'threads_schedule',
          input: {
            message: schedule.message,
            when: { at: new Date(STORY_START_MS + schedule.hours * HOUR_MS).toISOString() },
          },
        })),
        ...others,
      ],
    },
    { text: 'I asked you.' },
  );

  await nixie.runWorker('threads.conversation-1');
}
