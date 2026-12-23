import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startTestDiary } from '../questions/test-utils/start-test-diary.ts';

test('it opens the private words of a card to the user who asks for them, and notes when', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');

  ctx.testHost.clock.advance(5000);

  const opened = await ctx.open(actionID);
  const openedAtMs = await ctx.readOpenedAtMs('diary.book', 'book-1');
  const activity = await ctx.you.act('kernel.activity', {});

  expect({ opened, openedAtMs }).toMatchObject({
    opened: {
      value: {
        result: { kind: 'asked' },
        input: { kind: 'present', value: { body: 'larkspur', book: 'book-1' } },
        card: {
          sentence: 'Write a private page',
          fields: [
            { label: 'Book', value: 'book-1' },
            {
              label: 'Text',
              value: 'larkspur',
              edit: { path: ['body'], kind: 'text' },
              isPrivate: true,
            },
          ],
        },
      },
    },
    openedAtMs: 1_005_000,
  });

  expect(activity).toMatchObject({ value: { records: [{ operation: 'diary.write' }] } });
});

test('it counts an opening of the card for the page that its action then wrote', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');

  await ctx.open(actionID);

  const answered = await ctx.answer({ choice: 'approve' });

  invariant(answered.kind === 'done' && answered.value.kind === 'answered', 'the page is written');
  invariant(answered.value.result.kind === 'done', answered.value.result.kind);

  const written = z.object({ page: z.string() }).parse(answered.value.result.value);

  const openedAtMs = await ctx.readOpenedAtMs('diary.page', written.page);

  expect(openedAtMs).toBe(1_000_000);
});

test('it reads no opening of what nobody opened', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');

  await ctx.you.act('kernel.result', { actionID });

  const openedAtMs = await ctx.readOpenedAtMs('diary.book', 'book-1');

  expect(openedAtMs).toBeNull();
});

test('it keeps private words closed from an actor other than the user, whatever it asks for', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');
  const read = await ctx.helper.act('kernel.result', { actionID, showPrivate: true });
  const openings = await ctx.readOpenings();

  expect({ read, openings }).toMatchObject({
    read: { value: { input: { kind: 'private' }, card: null } },
    openings: [],
  });
});

test('it says that private words were forgotten, and notes no opening', async () => {
  const ctx = await startTestDiary();
  const actionID = await ctx.write('larkspur');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const opened = await ctx.open(actionID);
  const openings = await ctx.readOpenings();

  expect({ opened, openings }).toMatchObject({
    opened: { value: { input: { kind: 'forgotten' }, card: null } },
    openings: [],
  });
});
