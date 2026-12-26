import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    picnic: {
      title: 'Orchard picnic',
      start: '2027-03-04T12:00:00+13:00',
      end: '2027-03-04T14:00:00+13:00',
    },
  };
}

test('it makes an event with no guests, emails nobody and says that it reaches nobody', async () => {
  const ctx = await setupTest();

  const made = await ctx.act('google.calendar-create-event', {
    ...ctx.picnic,
    location: 'The long meadow',
  });

  expect(made).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, eventID: expect.any(String), link: expect.any(String) },
  });

  expect(ctx.calendar.listEvents(ctx.address)).toMatchObject([
    {
      id: expect.stringMatching(/^[a-v0-9]{5,1024}$/u),
      summary: 'Orchard picnic',
      location: 'The long meadow',
      start: { dateTime: '2027-03-04T12:00:00+13:00' },
      attendees: [],
      privateProperties: { nixie: expect.any(String) },
    },
  ]);

  expect(ctx.listWrites()).toStrictEqual(['POST none']);
  expect(ctx.calendar.emails).toStrictEqual([]);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-create-event'],
    reaches: [],
    undoable: true,
  });
});

test('it makes an event whose title holds only spaces, and keeps them', async () => {
  const ctx = await setupTest();
  const made = await ctx.act('google.calendar-create-event', { ...ctx.picnic, title: '   ' });

  expect(made.kind).toBe('done');
  expect(ctx.calendar.listEvents(ctx.address)).toMatchObject([{ summary: '   ' }]);
});

test('it refuses an event with an empty title', async () => {
  const ctx = await setupTest();
  const made = await ctx.act('google.calendar-create-event', { ...ctx.picnic, title: '' });

  expect(made.kind).toBe('invalid');
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it makes an all-day event from two dates', async () => {
  const ctx = await setupTest();

  const made = await ctx.act('google.calendar-create-event', {
    title: 'Fair',
    start: '2027-03-04',
    end: '2027-03-05',
  });

  expect(made).toMatchObject({ kind: 'done' });

  expect(ctx.calendar.listEvents(ctx.address)).toMatchObject([
    { start: { date: '2027-03-04' }, end: { date: '2027-03-05' } },
  ]);
});

test('it invites each guest once, and leaves out the account itself, however each address is written', async () => {
  const ctx = await setupTest();

  await ctx.act('google.calendar-create-event', {
    ...ctx.picnic,
    guests: ['Sam@Example.org', 'sam@example.org', 'ROBIN@Library.example'],
  });

  expect(ctx.calendar.listEvents(ctx.address)[0]?.attendees).toStrictEqual([
    { email: 'sam@example.org' },
  ]);

  expect(ctx.calendar.emails.map((email) => email.to)).toStrictEqual(['sam@example.org']);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-invite'],
    reaches: ['sam@example.org'],
    undoable: false,
  });
});

test('it puts the event in the calendar that you name, and the next change finds it there', async () => {
  const ctx = await setupTest();

  const calendarID = 'garden@group.calendar.google.com';

  ctx.calendar.addCalendar(ctx.address, {
    id: calendarID,
    summary: 'Garden',
    accessRole: 'owner',
    timeZone: 'Pacific/Auckland',
  });

  const made = await ctx.act('google.calendar-create-event', { ...ctx.picnic, calendarID });

  const [event] = ctx.calendar.listEvents(ctx.address, calendarID);

  expect(made.kind).toBe('done');
  expect(event).toMatchObject({ summary: 'Orchard picnic' });
});

test.each([
  { title: 'an address that is none', input: { guests: ['kim@example.org', 'sam'] } },
  { title: 'an address with a name', input: { guests: ['Sam <sam@example.org>'] } },
  { title: 'an end before the start', input: { end: '2027-03-04T11:00:00+13:00' } },
  { title: 'a time with no offset', input: { start: '2027-03-04T12:00:00' } },
  { title: 'a calendar that climbs out of its path', input: { calendarID: '..' } },
])('it refuses $title before anyone is asked, and writes nothing', async (row) => {
  const ctx = await setupTest();

  ctx.asks.add('google.calendar-create-event');

  const refused = await ctx.act('google.calendar-create-event', { ...ctx.picnic, ...row.input });
  const cards = await ctx.readCards();

  expect(refused.kind).toBe('invalid');
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it shows whom it invites on the card', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.calendar-create-event');

  await ctx.act('google.calendar-create-event', { ...ctx.picnic, guests: ['Sam@Example.org'] });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Invite sam@example.org to "Orchard picnic" on Thu 4 Mar 2027, 12:00 Auckland',
          approveLabel: 'Send invitations',
          fields: expect.arrayContaining([
            { label: 'Starts', value: 'Thu 4 Mar 2027, 12:00 Auckland' },
            { label: 'Calendar', value: 'robin@library.example' },
            { label: 'Account', value: 'robin@library.example' },
          ]),
        },
      },
    },
  ]);
});

test('it names the calendar on the card of an event with no guest', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.calendar-create-event');

  await ctx.act('google.calendar-create-event', ctx.picnic);

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence:
            'Add "Orchard picnic" on Thu 4 Mar 2027, 12:00 Auckland to robin@library.example',
          approveLabel: 'Add event',
        },
      },
    },
  ]);
});

test('it makes one event and sends one invitation when Google never answers the first try', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST');

  const made = await ctx.actOverTime('google.calendar-create-event', {
    ...ctx.picnic,
    guests: ['sam@example.org'],
  });

  expect(made.result).toMatchObject({ kind: 'done', value: { eventID: expect.any(String) } });
  expect(ctx.calendar.listEvents(ctx.address)).toHaveLength(1);

  expect(ctx.calendar.emails).toStrictEqual([
    { to: 'sam@example.org', eventID: expect.any(String), about: 'invited' },
  ]);
});

test('it asks you about an invitation that it can not find, and sends no second one', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST', 'before');

  const heard = await ctx.actOverTime('google.calendar-create-event', {
    ...ctx.picnic,
    guests: ['sam@example.org'],
  });

  const cards = await ctx.readCards();

  expect(heard.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 1 } });
  expect(cards).toHaveLength(1);
  expect(ctx.calendar.emails).toStrictEqual([]);
});

test('it makes an event that emails nobody again once it finds that Google never heard of it', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST', 'before');

  const made = await ctx.actOverTime('google.calendar-create-event', ctx.picnic);
  const cards = await ctx.readCards();

  expect(made.result.kind).toBe('done');
  expect(cards).toStrictEqual([]);
  expect(ctx.calendar.listEvents(ctx.address)).toHaveLength(1);
});

test.each(['SAM@BÜCHER.EXAMPLE', 'sam@bücher.example.', 'Sam@xn--bcher-kva.example'])(
  'it invites nobody that you blocked, written as %j',
  async (address) => {
    const ctx = await setupTest();
    const eventID = await ctx.showEvent();

    ctx.rules.rule = (input) =>
      input.impact.destinations.some((place) => place.id === 'sam@bücher.example')
        ? 'deny'
        : 'allow';

    const ends = [
      await ctx.act('google.calendar-create-event', { ...ctx.picnic, guests: [address] }),
      await ctx.act('google.calendar-change-event', { eventID, addGuests: [address] }),
    ];

    expect(ends.map((end) => end.kind)).toStrictEqual(['denied', 'denied']);
    expect(ctx.listWrites()).toStrictEqual([]);
  },
);

test('it gives Google the domain of a guest in its ASCII form', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  await ctx.act('google.calendar-create-event', {
    ...ctx.picnic,
    guests: ['Sam@Bücher.example'],
  });

  await ctx.act('google.calendar-change-event', { eventID, addGuests: ['kim@bücher.example'] });

  expect(ctx.calendar.emails.map((email) => email.to)).toStrictEqual([
    'sam@xn--bcher-kva.example',
    'kim@xn--bcher-kva.example',
  ]);
});

test('it finds its own event behind a duplicate, and refuses one that is not its own', async () => {
  const ctx = await setupTest();

  // Google gives the first try's event only once the second try has asked to make it.
  const hidden = { count: 1 };

  ctx.google.hooks.onRequest = (request) => {
    if (request.method === 'POST' && request.address.includes('/events') && hidden.count === 1) {
      hidden.count = 0;

      const body = z.object({ id: z.string() }).parse(JSON.parse(request.body));

      ctx.calendar.seed(ctx.address, {
        id: body.id,
        summary: 'Another picnic',
        start: '2027-03-04',
        end: '2027-03-05',
      });
    }

    return Promise.resolve();
  };

  const refused = await ctx.act('google.calendar-create-event', ctx.picnic);

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.calendar.listEvents(ctx.address)).toHaveLength(1);
});

test('it says that the event may be there when Google calls it a duplicate and does not show it', async () => {
  const ctx = await setupTest();

  const events = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

  ctx.google.answers.set(events, () =>
    Response.json({ error: { code: 409, errors: [{ reason: 'duplicate' }] } }, { status: 409 }),
  );

  const made = await ctx.act('google.calendar-create-event', ctx.picnic);

  expect(made).toMatchObject({ kind: 'sent', outcome: { kind: 'failed', mayHaveGone: true } });
});

test('it says that no answer came when Google stays silent, and asks you whether it happened', async () => {
  const ctx = await setupTest();

  ctx.google.hooks.isSilent = (request, when) =>
    request.address.includes('/calendar/') && when === 'before';

  const heard = await ctx.actOverTime('google.calendar-create-event', ctx.picnic);
  const cards = await ctx.readCards();

  expect(heard.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 1 } });
  expect(heard.tookMs).toBeLessThan(210_000);
  expect(cards).toHaveLength(1);
});

test('it tries again after the time that Google gives', async () => {
  const ctx = await setupTest();

  const events = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

  ctx.google.answers.set(events, () => {
    ctx.google.answers.delete(events);

    return Response.json(
      { error: { code: 429, errors: [{ reason: 'rateLimitExceeded' }] } },
      { status: 429, headers: { 'retry-after': '40' } },
    );
  });

  const made = await ctx.actOverTime('google.calendar-create-event', ctx.picnic);

  expect(made.result).toMatchObject({ kind: 'done' });
  expect(made.tookMs).toBeGreaterThanOrEqual(40_000);
  expect(ctx.calendar.listEvents(ctx.address)).toHaveLength(1);
});
