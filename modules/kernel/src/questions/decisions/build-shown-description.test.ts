import { expect, test } from 'bun:test';
import { startTestDiary } from '../test-utils/start-test-diary.ts';

test('it gives a private word in no reply about a card that waits, but the one that asks for it', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');
  const card = await ctx.readCard();

  const stale = await ctx.testHost.capability().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: 'an older one',
  });

  const replies = await ctx.readReplies();
  const closed = await ctx.you.act('kernel.result', { actionID });
  const opened = await ctx.open(actionID);

  expect(stale).toMatchObject({
    value: {
      kind: 'stale',
      current: {
        fields: [
          { label: 'Book', value: 'book-1' },
          { label: 'Text', isPrivate: true },
        ],
      },
    },
  });

  expect(replies.waiting.map((question) => question.description)).toMatchObject([
    {
      value: {
        fields: [
          { label: 'Book', value: 'book-1' },
          { label: 'Text', isPrivate: true },
        ],
      },
    },
  ]);

  expect(JSON.stringify({ stale, replies, closed })).not.toInclude('larkspur');
  expect(JSON.stringify(opened)).toInclude('larkspur');
});

test('it gives a private word in no reply about an action that ran with an edit to it', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');

  const answered = await ctx.answer({
    choice: 'approve',
    edits: [{ path: ['body'], value: 'larkspur again' }],
  });

  await ctx.testHost.runWorker('kernel.due');

  const replies = await ctx.readReplies();
  const asked = await ctx.helper.act('kernel.result', { actionID });

  expect(replies.activity).toMatchObject({
    value: {
      records: [
        {
          summary: {
            sentence: 'Write a private page',
            fields: [
              { label: 'Book', value: 'book-1' },
              { label: 'Text', isPrivate: true },
            ],
          },
        },
        { operation: 'kernel.answer' },
      ],
    },
  });

  expect(ctx.testHost.notices).toHaveLength(1);
  expect(JSON.stringify({ answered, replies, asked })).not.toInclude('larkspur');
});
