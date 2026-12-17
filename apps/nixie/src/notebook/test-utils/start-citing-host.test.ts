import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startCitingHost } from './start-citing-host.ts';

function setupTest() {
  return startCitingHost({ startMs: Date.parse('2031-03-05T08:00:00.000Z') });
}

test('it leaves the messages and reminders a forgotten note cited, and their activity, as they were', async () => {
  const ctx = await setupTest();

  await ctx.you.act('conversation.post', { text: 'The kiln cools by noon.' });

  await ctx.you.act('reminders.set', {
    text: 'Glaze the bowls.',
    dueAtMs: Date.parse('2031-03-05T09:00:00.000Z'),
  });

  ctx.clock.advance(60 * 60_000);

  await ctx.runScheduler();
  await ctx.runScheduler();

  const written = await ctx.you.act('notebook.write', { title: 'Kiln log', body: 'Firing notes.' });

  invariant(written.kind === 'done', `the note write ended ${written.kind}`);

  const cited = [
    ...(await ctx.readEventIDs('conversation.posted')),
    ...(await ctx.readEventIDs('reminders.set')),
    ...(await ctx.readEventIDs('conversation.received')),
  ];

  invariant(cited.length === 3, `expected 3 cited events, found ${cited.length}`);

  const links = await Promise.all(
    cited.map((eventID) =>
      ctx.you.act('notebook.link', {
        fromNoteID: written.value.noteID,
        to: { kind: 'event', eventID },
        type: 'cites',
      }),
    ),
  );

  invariant(
    links.every((link) => link.kind === 'done' && link.value.kind === 'linked'),
    `the note did not cite every event: ${JSON.stringify(links)}`,
  );

  const forgot = await ctx.you.act('notebook.forget', { noteID: written.value.noteID, version: 1 });

  invariant(
    forgot.kind === 'done' && forgot.value.kind === 'forgotten',
    `the forget ended ${JSON.stringify(forgot)}`,
  );

  const activity = await ctx.you.act('kernel.activity', {});

  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  const left = {
    reasons: activity.value.records.map((record) => [
      record.operation,
      record.rulings.map((ruling) => ruling.ruling.reason.text),
    ]),
    note: await ctx.you.act('notebook.read', { noteID: written.value.noteID }),
    messages: await ctx.you.act('conversation.read', {}),
    reminders: await ctx.you.act('reminders.list', { include: 'all' }),
  };

  expect(left).toStrictEqual({
    reasons: [
      ['conversation.post', ['you acted', 'you acted']],
      ['reminders.set', ['you acted', 'you acted']],
      [
        'notebook.write',
        ['The reason for this ruling was forgotten.', 'The reason for this ruling was forgotten.'],
      ],
      [
        'notebook.link',
        ['The reason for this ruling was forgotten.', 'The reason for this ruling was forgotten.'],
      ],
      [
        'notebook.link',
        ['The reason for this ruling was forgotten.', 'The reason for this ruling was forgotten.'],
      ],
      [
        'notebook.link',
        ['The reason for this ruling was forgotten.', 'The reason for this ruling was forgotten.'],
      ],
      ['notebook.forget', ['you acted', 'you acted']],
    ],
    note: expect.objectContaining({ kind: 'done', value: { kind: 'not-found' } }),
    messages: expect.objectContaining({
      kind: 'done',
      value: [
        expect.objectContaining({ state: 'present', text: 'The kiln cools by noon.' }),
        expect.objectContaining({ state: 'present', text: 'Glaze the bowls.' }),
      ],
    }),
    reminders: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ text: 'Glaze the bowls.', state: 'delivered' })],
    }),
  });
});
