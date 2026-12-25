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
  ['google.calendar-change-event', { title: 'Plums' }],
  ['google.calendar-cancel-event', {}],
])(
  'it tries %s again when it emails nobody, and asks you once Google stays silent through that too',
  async (operation, input) => {
    const ctx = await setupTest();
    const eventID = await ctx.showEvent();

    ctx.google.hooks.isSilent = (request, when) => request.method !== 'GET' && when === 'before';

    const heard = await ctx.actOverTime(operation, { eventID, ...input });
    const cards = await ctx.readCards();

    expect(heard.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 2 } });
    expect(heard.tookMs).toBeWithin(120_000, 210_000);
    expect(cards).toHaveLength(1);
  },
);

test('it makes a change that Google limits four times, on the fifth try', async () => {
  const ctx = await setupTest();

  const events = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const limits = { left: 4 };

  ctx.google.answers.set(events, () => {
    limits.left -= 1;

    if (limits.left === 0) {
      ctx.google.answers.delete(events);
    }

    return Response.json({}, { status: 429 });
  });

  await ctx.actOverTime('google.calendar-create-event', {
    title: 'Fair',
    start: '2027-03-04',
    end: '2027-03-05',
  });

  await ctx.advance(8 * 60_000);
  await ctx.advance(30 * 60_000);

  const cards = await ctx.readCards();

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
  expect(ctx.calendar.listEvents(ctx.address)).toHaveLength(1);
  expect(cards).toStrictEqual([]);
});

test('it asks you after the second silence, also when Google limits a try between the two', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  const event = 'https://www.googleapis.com/calendar/v3/calendars/primary/events/pears';
  const writes = { count: 0 };

  // The sign-in renews meanwhile, so only the event's own address is silent.
  ctx.google.hooks.isSilent = (request, when) => {
    if (request.method === 'GET' || when !== 'before' || request.address !== event) {
      return false;
    }

    writes.count += 1;

    if (writes.count !== 2) {
      return true;
    }

    ctx.google.answers.set(event, () => {
      ctx.google.answers.delete(event);

      return Response.json({}, { status: 429 });
    });

    return false;
  };

  await ctx.actOverTime('google.calendar-change-event', { eventID, title: 'Plums' });

  // The limited try comes again, that try gives up, and then its look asks.
  await ctx.advance(8 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);

  const cards = await ctx.readCards();

  expect({ writes: writes.count, cards: cards.length }).toStrictEqual({ writes: 3, cards: 1 });
});

test('it asks you after the second silence, also when nixie died after the first', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  const writes = { count: 0 };
  const died = Promise.withResolvers<void>();

  // The sign-in renews after the restart, so only the event's own address is silent.
  ctx.google.hooks.isSilent = (request, when) => {
    if (request.method === 'GET' || when !== 'before' || !request.address.endsWith('/pears')) {
      return false;
    }

    writes.count += 1;

    died.resolve();

    return true;
  };

  void ctx.act('google.calendar-change-event', { eventID, title: 'Plums' });

  await died.promise;

  await ctx.crash();

  // The look finds nothing, the second try gives up, and then its look asks.
  await ctx.advance(8 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);
  await ctx.advance(30 * 60_000);

  const cards = await ctx.readCards();

  expect({ writes: writes.count, cards: cards.length }).toStrictEqual({ writes: 2, cards: 1 });
});

test('it asks you after one try when Google may have emailed somebody', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);

  ctx.google.hooks.isSilent = (request, when) => request.method !== 'GET' && when === 'before';

  const heard = await ctx.actOverTime('google.calendar-respond', { eventID, answer: 'accepted' });
  const cards = await ctx.readCards();

  expect(heard.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 1 } });
  expect(cards).toHaveLength(1);
});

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

test('it shows the whole change on the card of work that is held to one of two accounts', async () => {
  const ctx = await setupTest();

  await ctx.connect({ subject: '1002', address: 'kit@example.org' });

  ctx.asks.add('google.calendar-create-event');

  const asked = await ctx.actInRun(
    'run-1',
    'google.calendar-create-event',
    [{ type: 'google.account', in: [ctx.accountID] }],
    { title: 'Fair', start: '2027-03-04', end: '2027-03-05', guests: ['sam@example.org'] },
  );

  const cards = await ctx.readCards();

  await ctx.approve();

  expect(asked).toMatchObject({ kind: 'asked' });

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Invite sam@example.org to "Fair" on Thu 4 Mar 2027 (all day)',
          fields: expect.arrayContaining([
            { label: 'Guests', value: 'sam@example.org' },
            { label: 'Account', value: 'the one Google account that this work may use' },
          ]),
        },
      },
    },
  ]);

  expect(ctx.calendar.listEvents(ctx.address)).toMatchObject([{ summary: 'Fair' }]);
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
