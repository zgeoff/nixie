import { expect, test } from 'bun:test';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    invitation: {
      summary: 'Harvest supper',
      organizer: 'Boss@Example.org',
      attendees: [
        { email: 'Boss@Example.org', responseStatus: 'accepted' },
        { email: 'robin@library.example', responseStatus: 'needsAction' },
        { email: 'sam@example.org', comment: 'Running late', additionalGuests: 1 },
      ],
    },
    respond: (eventID: string, answer = 'accepted') =>
      host.act('google.calendar-respond', { eventID, answer }),
    getAttendees: () => host.calendar.getEvent(host.address, 'pears').attendees,
  };
}

test('it sets the answer of the account, keeps the other entries, and emails the organizer', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);
  const answered = await ctx.respond(eventID, 'declined');

  expect(answered).toMatchObject({ kind: 'done', value: { eventID } });

  expect(ctx.getAttendees()).toStrictEqual([
    { email: 'Boss@Example.org', responseStatus: 'accepted' },
    { email: 'robin@library.example', responseStatus: 'declined' },
    {
      email: 'sam@example.org',
      comment: 'Running late',
      additionalGuests: 1,
      responseStatus: 'needsAction',
    },
  ]);

  expect(ctx.calendar.emails).toStrictEqual([
    { to: 'Boss@Example.org', eventID: 'pears', about: 'answered' },
  ]);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-invite'],
    reaches: ['boss@example.org'],
    undoable: false,
  });
});

test('it says on the card whom it tells which answer, and which event it is about', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ ...ctx.invitation, location: 'The long table' });

  ctx.asks.add('google.calendar-respond');

  await ctx.respond(eventID, 'tentative');

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence:
            'Tell boss@example.org you tentatively accepted "Harvest supper" on Tue 2 Mar 2027, 09:00 Auckland',
          approveLabel: 'Send response',
          fields: [
            { label: 'Title', value: 'Harvest supper' },
            { label: 'Starts', value: 'Tue 2 Mar 2027, 09:00 Auckland' },
            { label: 'Ends', value: 'Tue 2 Mar 2027, 10:00 Auckland' },
            { label: 'Calendar', value: 'robin@library.example' },
            { label: 'Place', value: 'The long table' },
            { label: 'Guests', value: 'boss@example.org, sam@example.org' },
            { label: 'Organizer', value: 'boss@example.org' },
            { label: 'Account', value: 'robin@library.example' },
            { label: 'Contacts', value: 'https://www.googleapis.com' },
          ],
        },
      },
    },
  ]);
});

test('it says on the card for an event of its own that it notes the answer', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ ...ctx.invitation, organizer: ctx.address });

  ctx.asks.add('google.calendar-respond');

  await ctx.respond(eventID, 'declined');

  const [card] = await ctx.readCards();

  expect(card).toMatchObject({
    description: {
      value: {
        sentence: 'Note that you declined "Harvest supper" on Tue 2 Mar 2027, 09:00 Auckland',
      },
    },
  });
});

test('it keeps the guests that Google left out of the event', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    ...ctx.invitation,
    hiddenGuests: ['hidden@example.org'],
  });

  await ctx.respond(eventID);

  const event = ctx.calendar.getEvent(ctx.address, 'pears');

  expect(event.hiddenGuests).toStrictEqual(['hidden@example.org']);
  expect(event.attendees).toHaveLength(3);
});

test('it answers an event that the account itself organizes and is a guest of, and emails nobody', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ ...ctx.invitation, organizer: ctx.address });
  const answered = await ctx.respond(eventID, 'declined');
  const cancelled = await ctx.act('google.calendar-cancel-event', { eventID });

  expect(answered).toMatchObject({ kind: 'done', value: { eventID } });

  expect(ctx.getAttendees()).toContainEqual({
    email: 'robin@library.example',
    responseStatus: 'declined',
  });

  expect(ctx.listWrites()).toStrictEqual(['PATCH none', 'DELETE all']);
  expect(cancelled.kind).toBe('done');
});

test.each([
  {
    title: 'an event of its own that it is no guest of',
    event: { organizer: undefined, attendees: [{ email: 'sam@example.org' }] },
    kind: 'not-invited',
  },
  {
    title: 'an event that it is no guest of',
    event: { attendees: [{ email: 'sam@example.org' }] },
    kind: 'not-invited',
  },
  { title: 'an event with no organizer', event: { organizer: null }, kind: 'no-organizer' },
  {
    title: 'an organizer whose address nixie cannot write',
    event: { organizer: 'jürgen@example.org' },
    kind: 'no-organizer',
  },
])('it refuses to answer $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();

  const { organizer, ...invitation } = ctx.invitation;
  const wanted = { organizer, ...row.event };

  const eventID = await ctx.showEvent({
    ...invitation,
    ...row.event,
    organizer: wanted.organizer === undefined ? ctx.address : wanted.organizer,
  });

  ctx.asks.add('google.calendar-respond');

  const refused = await ctx.respond(eventID);
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
  expect(cards).toStrictEqual([]);
});

test("it refuses to answer from another person's calendar, because Google would send it as that person", async () => {
  const ctx = await setupTest();

  ctx.calendar.addCalendar(ctx.address, {
    id: 'sam@example.org',
    summary: 'Sam',
    accessRole: 'writer',
    timeZone: 'Pacific/Auckland',
  });

  const eventID = await ctx.showEvent(ctx.invitation, 'sam@example.org');

  ctx.asks.add('google.calendar-respond');

  const refused = await ctx.respond(eventID);
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'other-calendar' } });
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it answers nobody when another person organizes the event by now', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);

  ctx.calendar.change(ctx.address, 'pears', { organizer: 'other@example.org' });

  const refused = await ctx.respond(eventID);

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.calendar.emails).toStrictEqual([]);
});

test('it answers nobody about an event that is gone', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);

  ctx.google.answers.set(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events/pears',
    () => Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 }),
  );

  const refused = await ctx.respond(eventID);

  expect(refused).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'Google no longer has this event.' },
  });
});

test('it answers an organizer whose address Google now writes in another form', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);

  ctx.calendar.change(ctx.address, 'pears', { organizer: 'boss@EXAMPLE.org' });

  const answered = await ctx.respond(eventID);

  expect(answered.kind).toBe('done');
});

test('it emails the organizer once when the answer of Google is lost', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(ctx.invitation);

  ctx.loseAnswerTo('PATCH');

  const answered = await ctx.actOverTime('google.calendar-respond', {
    eventID,
    answer: 'tentative',
  });

  expect(answered.result).toMatchObject({ kind: 'done', value: { eventID } });
  expect(ctx.calendar.emails).toHaveLength(1);
});
