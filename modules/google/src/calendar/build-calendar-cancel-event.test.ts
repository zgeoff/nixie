import { expect, test } from 'bun:test';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    cancel: (eventID: string) => host.act('google.calendar-cancel-event', { eventID }),
    getPears: () => host.calendar.getEvent(host.address, 'pears'),
  };
}

test('it cancels an event with no guests and emails nobody', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();
  const cancelled = await ctx.cancel(eventID);

  expect(cancelled).toMatchObject({ kind: 'done', value: { eventID } });
  expect(ctx.getPears().status).toBe('cancelled');
  expect(ctx.listWrites()).toStrictEqual(['DELETE none']);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-cancel-event'],
    reaches: [],
    undoable: true,
  });
});

test('it emails each guest of an event that it cancels', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    attendees: [{ email: 'Sam@Example.org' }, { email: 'lee@example.org' }],
  });

  await ctx.cancel(eventID);

  expect(ctx.listWrites()).toStrictEqual(['DELETE all']);
  expect(ctx.calendar.emails).toHaveLength(2);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-invite'],
    reaches: ['sam@example.org', 'lee@example.org'],
    undoable: false,
  });
});

test('it says on the card whom Google emails, when the event is, and where', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    location: 'The near row',
    attendees: [{ email: 'Sam@Example.org' }, { email: 'lee@example.org' }],
  });

  ctx.asks.add('google.calendar-cancel-event');

  await ctx.cancel(eventID);

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence:
            'Cancel "Prune the pears" on Tue 2 Mar 2027, 09:00 Auckland and email sam@example.org, lee@example.org',
          approveLabel: 'Cancel and email',
          fields: [
            { label: 'Title', value: 'Prune the pears' },
            { label: 'Starts', value: 'Tue 2 Mar 2027, 09:00 Auckland' },
            { label: 'Ends', value: 'Tue 2 Mar 2027, 10:00 Auckland' },
            { label: 'Calendar', value: 'robin@library.example' },
            { label: 'Place', value: 'The near row' },
            { label: 'Guests', value: 'sam@example.org, lee@example.org' },
            { label: 'Account', value: 'robin@library.example' },
            { label: 'Contacts', value: 'https://www.googleapis.com' },
          ],
        },
      },
    },
  ]);
});

test('it says on the card of an event with no guest only what it cancels', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  ctx.asks.add('google.calendar-cancel-event');

  await ctx.cancel(eventID);

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Cancel "Prune the pears" on Tue 2 Mar 2027, 09:00 Auckland',
          approveLabel: 'Cancel event',
        },
      },
    },
  ]);
});

test('it refuses a second cancellation and a change of an event that it cancelled', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  await ctx.cancel(eventID);

  const again = await ctx.cancel(eventID);
  const changed = await ctx.act('google.calendar-change-event', { eventID, title: 'Mine' });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'cancelled' } });
  expect(changed).toMatchObject({ kind: 'refused', refusal: { kind: 'cancelled' } });
});

test('it counts an event that somebody cancelled already as cancelled, and writes nothing', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', { status: 'cancelled' });

  const cancelled = await ctx.cancel(eventID);

  expect(cancelled.kind).toBe('done');
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it counts an event that somebody cancels between the read and the write as cancelled', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  ctx.google.hooks.onRequest = (request) => {
    if (request.method === 'DELETE') {
      ctx.calendar.change(ctx.address, 'pears', { status: 'cancelled' });
    }

    return Promise.resolve();
  };

  const cancelled = await ctx.cancel(eventID);

  expect(cancelled.kind).toBe('done');
});

test.each([
  {
    title: 'an event that another account organizes',
    event: { organizer: 'boss@example.org', attendees: [{ email: 'robin@library.example' }] },
    kind: 'not-organizer',
  },
  {
    title: 'an event with a guest whose address nixie cannot write',
    event: { attendees: [{ email: 'jürgen@example.org' }] },
    kind: 'unwritable-guest',
  },
])('it refuses to cancel $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(row.event);

  ctx.asks.add('google.calendar-cancel-event');

  const refused = await ctx.cancel(eventID);
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'joined', attendees: [{ email: 'sam@example.org' }, { email: 'late@example.org' }] },
  { title: 'was the last one and left', attendees: [] },
])('it cancels nothing when a guest $title since nixie read the event', async (row) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', { attendees: row.attendees });

  const refused = await ctx.cancel(eventID);

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.getPears().status).toBe('confirmed');
});

test('it starts again from the read when the event changes between the read and the write', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  const moved = { count: 0 };

  ctx.google.hooks.onRequest = (request) => {
    if (request.method === 'DELETE' && moved.count === 0) {
      moved.count += 1;

      ctx.calendar.change(ctx.address, 'pears', { location: 'The far row' });
    }

    return Promise.resolve();
  };

  const cancelled = await ctx.cancel(eventID);

  expect(cancelled.kind).toBe('done');
  expect(ctx.listWrites()).toHaveLength(2);
  expect(ctx.getPears().status).toBe('cancelled');
});

test('it emails the guests once when the answer to the cancellation is lost', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.loseAnswerTo('DELETE');

  const cancelled = await ctx.actOverTime('google.calendar-cancel-event', { eventID });

  expect(cancelled.result).toMatchObject({ kind: 'done', value: { eventID } });

  expect(ctx.calendar.emails).toStrictEqual([
    { to: 'sam@example.org', eventID: 'pears', about: 'cancelled' },
  ]);
});
