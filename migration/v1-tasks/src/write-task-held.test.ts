import { expect, test } from 'bun:test';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { writeTaskHeld } from './write-task-held';

function setupTest(answers: Readonly<Record<string, ConversionResult>>) {
  const acts: unknown[] = [];

  return {
    acts,
    session: {
      act: (role: 'owner' | 'assistant', operation: string, input: unknown) => {
        acts.push({ role, operation, input });

        return Promise.resolve(
          answers[operation] ?? ({ kind: 'refused', detail: 'not expected' } as const),
        );
      },
    },
  };
}

test('it pauses the task that was created, as you', async () => {
  const ctx = setupTest({ 'kernel.pause': { kind: 'done', value: null } });

  const held = await writeTaskHeld(ctx.session, { kind: 'done', value: { taskID: 'beds' } });

  expect({ held, acts: ctx.acts }).toStrictEqual({
    held: { kind: 'held' },
    acts: [
      {
        role: 'owner',
        operation: 'kernel.pause',
        input: { only: { type: 'tasks.task', id: 'beds' } },
      },
    ],
  });
});

test('it declines the one card that waits for the task', async () => {
  const ctx = setupTest({
    'kernel.questions': {
      kind: 'done',
      value: [
        { id: 'question-1', shortID: 'q1', description: { kind: 'drawn', version: 'v1' } },
        { id: 'question-2', shortID: 'q2', description: { kind: 'drawn', version: 'v4' } },
      ],
    },
    'kernel.answer': { kind: 'done', value: { kind: 'answered' } },
  });

  const held = await writeTaskHeld(ctx.session, { kind: 'asked', questionShortID: 'q2' });

  expect({ held, answer: ctx.acts.at(-1) }).toStrictEqual({
    held: { kind: 'held' },
    answer: {
      role: 'owner',
      operation: 'kernel.answer',
      input: { questionID: 'question-2', choice: 'reject', seenDescriptionVersion: 'v4' },
    },
  });
});

test.each([
  ['the pause is refused', { kind: 'done', value: { taskID: 'beds' } }, {}],
  [
    'the card is not listed',
    { kind: 'asked', questionShortID: 'q9' },
    { 'kernel.questions': { kind: 'done', value: [] } },
  ],
  [
    'the card is out of date',
    { kind: 'asked', questionShortID: 'q1' },
    {
      'kernel.questions': { kind: 'done', value: [{ id: 'question-1', shortID: 'q1' }] },
      'kernel.answer': { kind: 'done', value: { kind: 'stale' } },
    },
  ],
] as const)('it says that a task is loose when %s', async (_case, created, answers) => {
  const ctx = setupTest(answers);

  const held = await writeTaskHeld(ctx.session, created);

  expect(held).toStrictEqual({ kind: 'loose', detail: expect.any(String) });
});
