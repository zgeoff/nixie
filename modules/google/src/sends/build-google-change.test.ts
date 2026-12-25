import { expect, test } from 'bun:test';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    invitation: {
      organizer: 'boss@example.org',
      attendees: [{ email: 'boss@example.org' }, { email: 'robin@library.example' }],
    },
  };
}

test.each([
  { operation: 'google.calendar-change-event', input: { title: 'Plums' }, isInvited: false },
  { operation: 'google.calendar-cancel-event', input: {}, isInvited: false },
  { operation: 'google.calendar-respond', input: { answer: 'accepted' }, isInvited: true },
])(
  'it tells the caller of $operation that no answer came when Google reads and never writes',
  async (row) => {
    const ctx = await setupTest();

    const event = row.isInvited ? ctx.invitation : {};

    const eventID = await ctx.showEvent(event);

    ctx.google.hooks.isSilent = (request, when) => request.method !== 'GET' && when === 'before';

    const heard = await ctx.actOverTime(row.operation, { eventID, ...row.input });
    const cards = await ctx.readCards();

    expect(heard.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 2 } });
    expect(heard.tookMs).toBeLessThan(150_000);
    expect(cards).toHaveLength(1);
  },
);

test('it settles the account again after a card, and writes nothing once you turned it off', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  ctx.asks.add('google.calendar-cancel-event');

  await ctx.act('google.calendar-cancel-event', { eventID });
  await ctx.act('google.turn-off', { accountID: ctx.accountID });

  const answered = await ctx.approve();

  await ctx.settle();

  expect(answered).toMatchObject({ kind: 'done' });
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it asks which account to use while several fit, and names them', async () => {
  const ctx = await setupTest();
  const otherID = await ctx.connect({ subject: '1002', address: 'kit@example.org' });

  const input = { title: 'Fair', start: '2027-03-04', end: '2027-03-05' };

  const refused = await ctx.act('google.calendar-create-event', input);
  const made = await ctx.act('google.calendar-create-event', { ...input, accountID: otherID });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'choose-account',
      accounts: [{ accountID: ctx.accountID }, { accountID: otherID }],
    },
  });

  expect(made).toMatchObject({ kind: 'done', value: { accountID: otherID } });
  expect(ctx.calendar.listEvents('kit@example.org')).toHaveLength(1);
});
