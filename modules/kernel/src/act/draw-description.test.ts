import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestDiary } from '../questions/test-utils/start-test-diary.ts';

test('it draws no card whose private line edits an input that content leaves out', async () => {
  const ctx = await startTestDiary();
  const asked = await ctx.helper.act('diary.burn', { why: 'larkspur', book: 'book-1' });

  invariant(asked.kind === 'asked', asked.kind);

  const card = await ctx.readCard();
  const read = await ctx.you.act('kernel.result', { actionID: asked.actionID });

  expect({ description: card.description, read }).toMatchObject({
    description: { kind: 'failed' },
    read: { value: { input: { kind: 'private' } } },
  });
});
