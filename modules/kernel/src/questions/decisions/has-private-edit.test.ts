import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestDiary } from '../test-utils/start-test-diary.ts';

test.each([
  {
    name: 'a private line',
    edits: [{ path: ['body'], value: 'larkspur' }],
    expected: { kind: 'private' },
  },
  {
    name: 'a line the card does not have',
    edits: [{ path: ['bodi'], value: 'larkspur' }],
    expected: { kind: 'private' },
  },
])('it closes the input of an answer whose edit names $name', async (row) => {
  const ctx = await startTestDiary();

  await ctx.write('foxglove');

  const answered = await ctx.answer({ choice: 'approve', edits: row.edits });

  invariant('actionID' in answered, 'an answer is recorded');

  const read = await ctx.you.act('kernel.result', { actionID: answered.actionID });

  expect(read).toMatchObject({ value: { input: row.expected } });
});

test('it opens the input of an answer with no edit', async () => {
  const ctx = await startTestDiary();

  await ctx.write('foxglove');

  const answered = await ctx.answer({ choice: 'reject' });

  invariant('actionID' in answered, 'an answer is recorded');

  const read = await ctx.you.act('kernel.result', { actionID: answered.actionID });

  expect(read).toMatchObject({
    value: { input: { kind: 'present', value: { choice: 'reject' } } },
  });
});
