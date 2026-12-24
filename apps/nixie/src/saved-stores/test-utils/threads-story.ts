import type { JsonValue } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// The conversation asks for three things, is interrupted and tries again.
export const THREADS_STORY: StoryPart = {
  feature: 'threads',
  write: async (nixie) => {
    await writeAsked(nixie);
    await writeInterrupted(nixie);
    await writeRetried(nixie);
  },
  reads: [
    { operation: 'threads.read', input: { thread: 'conversation', order: 'oldest' } },
    { operation: 'threads.read', input: { thread: 'conversation', query: 'peppers' } },
  ],
};

const CONVERSATION = 'threads.conversation-1';
const NOTICES = 'kernel.due';

const openQuestion = z.object({
  id: z.string(),
  description: z.object({ version: z.string() }),
});

const openQuestions = z.array(openQuestion);

// The model asks for three mandates at once. The user approves one, rejects one and puts one off.
async function writeAsked(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', {
    text: 'Look after the three beds today.',
    zone: 'Europe/London',
    writtenAtMs: STORY_START_MS,
  });

  nixie.queueAnswers(
    {
      toolUses: ['north', 'middle', 'south'].map((bed) => ({
        name: 'rule_propose_mandate',
        input: {
          title: `The ${bed} bed today`,
          rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
          expires: '2026-03-02T20:00:00Z',
        },
      })),
    },
    { text: 'I asked you about each bed.' },
  );

  await nixie.runWorker(CONVERSATION);

  const listed = await nixie.act('kernel.questions', { state: 'open' });

  const [first, second, third] = openQuestions.parse(listed);

  invariant(first && second && third, 'the model asked for three mandates');

  await writeAnswer(nixie, second, { choice: 'reject' });

  // Notices of one time arrive in a random order. The rejection opens the turn on every run, so the
  // input that tells of the approved rule is always one without the gaps before the turn.
  nixie.advance(1);

  await writeAnswer(nixie, first, { choice: 'approve' });

  await writeAnswer(nixie, third, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + 4 * HOUR_MS,
  });

  nixie.queueAnswers({ text: 'I heard your answers.' });

  await nixie.runWorker(NOTICES);
  await nixie.runWorker(CONVERSATION);
}

async function writeAnswer(
  nixie: StoryNixie,
  question: z.infer<typeof openQuestion>,
  answer: Readonly<Record<string, JsonValue>>,
): Promise<void> {
  await nixie.act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    ...answer,
  });
}

async function writeInterrupted(nixie: StoryNixie): Promise<void> {
  const asked = Promise.withResolvers<void>();

  await nixie.act('conversation.post', { text: 'List every tomato there is.' });

  nixie.queueAnswers({
    text: 'Ailsa Craig, Alicante',
    gate: Promise.withResolvers<void>().promise,
    when: () => {
      asked.resolve();

      return true;
    },
  });

  const turn = nixie.runWorker(CONVERSATION);

  await asked.promise;

  await nixie.act('agent.interrupt', { threadID: 'conversation' });

  await turn;
}

// The step ends with a time to try the request again.
async function writeRetried(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'And the peppers?' });

  nixie.queueAnswers({ fail: { error: 'overloaded', detail: 'the shed is full' } });

  await nixie.runWorker(CONVERSATION);

  nixie.queueAnswers({ text: 'Sow the peppers in March.' });
  nixie.advance(HOUR_MS);

  await nixie.runWorker(CONVERSATION);
}
