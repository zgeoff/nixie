import { z } from 'zod';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie } from './types.ts';
import { writeStoryAnswer } from './write-story-answer.ts';
import { writeStorySource } from './write-story-source.ts';

const listedRule = z.object({
  rule: z.string(),
  version: z.int(),
  body: z.object({ name: z.string() }),
});

const listedRules = z.array(listedRule);

// The conversation asks to remember the same kind of thing three times, because no rule covers it.
// Three approvals suggest a rule, which the user turns into one.
export async function writeSuggestedRules(
  nixie: Pick<StoryNixie, 'act' | 'queueAnswers' | 'runWorker'>,
): Promise<void> {
  const listed = await nixie.act('rules.list', {});

  const starter = listedRules
    .parse(listed)
    .filter((rule) => rule.body.name.includes('allow-undoable-changes'));

  for (const rule of starter) {
    await nixie.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
  }

  const texts = ['The hose leaks', 'The rake is lent out', 'The gloves dry on the fence'];

  const source = await writeStorySource(nixie);

  await nixie.act('conversation.post', { text: 'Remember all of this.' });

  nixie.queueAnswers(
    {
      toolUses: texts.map((text) => ({
        name: 'memory_remember',
        input: {
          text,
          subject: 'shared',
          gist: 'a garden note',
          topic: 'Garden',
          sourceIDs: [source],
        },
      })),
    },
    { text: 'I asked you.' },
  );

  await nixie.runWorker('threads.conversation-1');

  for (const text of texts) {
    const question = await readStoryQuestion(nixie, text);

    await writeStoryAnswer(nixie, question, { choice: 'approve' });
  }

  await nixie.runWorker('rules.suggest-round');

  const suggested = await readStoryQuestion(nixie, 'Allow this from now on?');

  await writeStoryAnswer(nixie, suggested, { choice: 'approve' });
}
