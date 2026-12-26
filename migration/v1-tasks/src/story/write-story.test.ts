import { expect, test } from 'bun:test';
import type { ConversionResult, ConversionSession } from '@heynixie/v1-import/extension';
import { writeStory } from './write-story';

function setupTest(answer: ConversionResult) {
  const acts: unknown[] = [];

  const session: ConversionSession = {
    act: (role, operation, input) => {
      acts.push({ role, operation, input });

      return Promise.resolve(answer);
    },
  };

  return { acts, session };
}

test('it opens the transcript of a task with what it heard, and wakes nothing', async () => {
  const ctx = setupTest({ kind: 'done', value: {} });

  const lost = await writeStory(ctx.session, 'pond-1', {
    name: 'Ponds',
    brief: 'Know the ponds.',
    entries: [{ atMs: 0, from: 'from the conversation', text: 'Which pond?' }],
  });

  expect({ lost, acts: ctx.acts }).toStrictEqual({
    lost: null,
    acts: [
      {
        role: 'owner',
        operation: 'tasks.post',
        input: { to: 'pond-1', text: expect.toEndWith('Which pond?'), wake: false },
      },
    ],
  });
});

test('it says why the task took no message', async () => {
  const ctx = setupTest({ kind: 'refused', detail: 'the task ended' });

  const lost = await writeStory(ctx.session, 'pond-1', {
    name: 'Ponds',
    brief: 'Know the ponds.',
    entries: [{ atMs: 0, from: 'from the conversation', text: 'Which pond?' }],
  });

  expect(lost).toBe('{"kind":"refused","detail":"the task ended"}');
});
