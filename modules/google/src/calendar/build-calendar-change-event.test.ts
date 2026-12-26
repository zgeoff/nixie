import { expect, test } from 'bun:test';
import { pick } from '@zgeoff/std';
import { z } from 'zod';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    change: (input: object) => host.act('google.calendar-change-event', input),
    getPears: () => host.calendar.getEvent(host.address, 'pears'),
  };
}

test('it changes each field of an event with no guests, emails nobody and leaves its mark', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  const changed = await ctx.change({
    eventID,
    title: 'Prune the plums',
    start: '2027-03-02T11:00:00+13:00',
    end: '2027-03-02T12:00:00+13:00',
    location: 'The far row',
    description: 'Bring the long ladder.',
  });

  expect(changed).toMatchObject({ kind: 'done', value: { eventID } });

  expect(ctx.getPears()).toMatchObject({
    summary: 'Prune the plums',
    start: { dateTime: '2027-03-02T11:00:00+13:00' },
    end: { dateTime: '2027-03-02T12:00:00+13:00' },
    location: 'The far row',
    description: 'Bring the long ladder.',
    privateProperties: { nixie: expect.stringMatching(/^[0-9a-f]{16}$/u) },
  });

  expect(ctx.listWrites()).toStrictEqual(['PATCH none']);

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-change-event'],
    reaches: [],
    undoable: true,
  });
});

test('it changes a title to spaces alone, and keeps them', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();
  const changed = await ctx.change({ eventID, title: '   ' });

  expect(changed.kind).toBe('done');
  expect(ctx.getPears().summary).toBe('   ');
});

test('it refuses to change a title to an empty one', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();
  const changed = await ctx.change({ eventID, title: '' });

  expect(changed.kind).toBe('invalid');
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  [
    'a time to a whole day',
    ['2027-03-02T09:00:00+13:00', '2027-03-02T10:00:00+13:00'],
    ['2027-03-04', '2027-03-05'],
    { start: { date: '2027-03-04' }, end: { date: '2027-03-05' } },
  ],
  [
    'a whole day to a time',
    ['2027-03-02', '2027-03-03'],
    ['2027-03-04T09:00:00+13:00', '2027-03-04T10:00:00+13:00'],
    {
      start: { dateTime: '2027-03-04T09:00:00+13:00' },
      end: { dateTime: '2027-03-04T10:00:00+13:00' },
    },
  ],
] as const)('it moves an event from %s', async (_name, from, to, moved) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ start: from[0], end: from[1] });
  const changed = await ctx.change({ eventID, start: to[0], end: to[1] });

  const pears = ctx.getPears();

  expect(changed.kind).toBe('done');
  expect({ start: pears.start, end: pears.end }).toStrictEqual(moved);
});

test('it says on the card that the notes go on, and shortens them to what the card showed', async () => {
  const ctx = await setupTest();

  const shown = 'n'.repeat(2000);

  const eventID = await ctx.showEvent({ description: `${shown} and the rest` });

  ctx.asks.add('google.calendar-change-event');

  await ctx.change({ eventID, description: shown });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          fields: expect.arrayContaining([
            { label: 'Notes before', value: `${shown} […]` },
            { label: 'Notes after', value: shown },
          ]),
        },
      },
    },
  ]);
});

test('it leaves every field that you do not name', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ location: 'The near row', description: 'Bring gloves.' });

  await ctx.change({ eventID, title: 'Prune the plums' });

  expect(ctx.getPears()).toMatchObject({
    summary: 'Prune the plums',
    start: { dateTime: '2027-03-02T09:00:00+13:00' },
    location: 'The near row',
    description: 'Bring gloves.',
  });
});

test.each([
  ['title', { title: null, location: 'The far row' }, { location: 'The far row' }],
  ['times', { start: null, end: null, title: 'Prune the plums' }, { summary: 'Prune the plums' }],
  ['place', { location: null, title: 'Prune the plums' }, { summary: 'Prune the plums' }],
  ['notes', { description: null, title: 'Prune the plums' }, { summary: 'Prune the plums' }],
])('it keeps the %s that a change gives as null', async (_name, input, changed) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ location: 'The near row', description: 'Bring gloves.' });

  const before = pick(ctx.getPears(), ['summary', 'start', 'end', 'location', 'description']);

  const answered = await ctx.change({ eventID, ...input });

  expect(answered.kind).toBe('done');
  expect(ctx.getPears()).toMatchObject({ ...before, ...changed });
});

test('it gives your rules and the card a null field as one that is left out', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ location: 'The near row', description: 'Bring gloves.' });

  const judged = new Map<string, unknown>();

  ctx.rules.rule = (asked) => {
    judged.set(asked.operation, asked.input);

    return asked.operation === 'google.calendar-change-event' ? 'ask' : 'allow';
  };

  await ctx.change({
    eventID,
    title: 'Prune the plums',
    start: null,
    end: null,
    location: null,
    description: null,
  });

  const [card] = await ctx.readCards();

  expect(judged.get('google.calendar-change-event')).toStrictEqual({
    eventID,
    title: 'Prune the plums',
  });

  expect(card).toMatchObject({
    description: {
      value: {
        fields: expect.arrayContaining([
          { label: 'Title', value: 'Prune the pears → Prune the plums' },
          { label: 'Starts', value: 'Tue 2 Mar 2027, 09:00 Auckland' },
          { label: 'Ends', value: 'Tue 2 Mar 2027, 10:00 Auckland' },
          { label: 'Place', value: 'The near row' },
        ]),
      },
    },
  });
});

test('it says how to write each field on the field itself', async () => {
  const ctx = await setupTest();

  const operation = ctx.getFeature().feature.operations['google.calendar-change-event'];
  const schema = z.toJSONSchema(operation.input, { io: 'input' });

  expect(schema.properties).toMatchObject({
    title: { description: expect.any(String) },
    start: { description: expect.stringContaining('RFC 3339') },
    end: { description: expect.stringContaining('the day after its last day') },
    location: { description: expect.any(String) },
    description: { description: expect.any(String) },
  });
});

test('it reaches the guests that the event has and those that the change adds, each in one form', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    attendees: [
      { email: 'robin@library.example', responseStatus: 'accepted' },
      { email: 'Sam@Example.org', comment: 'No nuts please', additionalGuests: 2 },
      { email: 'lee@example.org' },
    ],
  });

  const changed = await ctx.change({
    eventID,
    addGuests: ['KIM@example.org', 'Robin@library.example'],
    removeGuests: ['Lee@Example.org'],
  });

  expect(changed.kind).toBe('done');

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.calendar-invite'],
    reaches: ['sam@example.org', 'lee@example.org', 'kim@example.org'],
    undoable: false,
  });

  expect(ctx.getPears().attendees).toStrictEqual([
    { email: 'robin@library.example', responseStatus: 'accepted' },
    {
      email: 'Sam@Example.org',
      comment: 'No nuts please',
      additionalGuests: 2,
      responseStatus: 'needsAction',
    },
    { email: 'kim@example.org' },
  ]);

  expect(ctx.calendar.emails.map((email) => email.to)).toStrictEqual([
    'Sam@Example.org',
    'lee@example.org',
    'kim@example.org',
  ]);
});

test('it still emails the last guest that a change takes off', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  await ctx.change({ eventID, removeGuests: ['sam@example.org'] });

  expect(ctx.getPears().attendees).toStrictEqual([]);
  expect(ctx.calendar.emails).toHaveLength(1);
  expect(ctx.impacts.at(-1)).toMatchObject({ reaches: ['sam@example.org'] });
});

test('it gives an event the title that nixie last saw after somebody renamed it in Google', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ location: 'The near row' });

  ctx.calendar.change(ctx.address, 'pears', { summary: 'Prune the plums' });

  const changed = await ctx.change({
    eventID,
    title: 'Prune the pears',
    location: 'The far row',
  });

  expect(changed.kind).toBe('done');
  expect(ctx.getPears()).toMatchObject({ summary: 'Prune the pears', location: 'The far row' });
});

test('it invites a guest again who left the event since nixie last read it', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', { attendees: [] });

  const changed = await ctx.change({ eventID, addGuests: ['sam@example.org'] });

  expect(changed.kind).toBe('done');
  expect(ctx.getPears().attendees).toMatchObject([{ email: 'sam@example.org' }]);
});

test.each([
  {
    title: 'the title and the times that it has',
    input: {
      title: 'Prune the pears',
      start: '2027-03-01T20:00:00Z',
      end: '2027-03-01T21:00:00Z',
    },
  },
  {
    title: 'a guest who is there already, written in another form',
    input: { addGuests: ['SAM@example.org'] },
  },
  {
    title: 'the event without the guest to take off',
    input: { removeGuests: ['lee@example.org'] },
  },
])('it writes nothing and emails nobody when Google shows $title', async (row) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });
  const changed = await ctx.change({ eventID, ...row.input });

  expect(changed).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('already stands as you asked') },
  });

  expect(ctx.listWrites()).toStrictEqual([]);
  expect(ctx.calendar.emails).toStrictEqual([]);
});

test('it does not take a guest for gone when Google leaves some out of the event', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    attendees: [{ email: 'sam@example.org' }, { email: 'lee@example.org' }],
  });

  ctx.calendar.change(ctx.address, 'pears', {
    attendees: [{ email: 'sam@example.org' }],
    hiddenGuests: ['lee@example.org'],
  });

  const changed = await ctx.change({ eventID, removeGuests: ['lee@example.org'] });

  expect(changed).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      reason: expect.stringContaining('The people whom Google would email'),
    },
  });

  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'nothing at all', event: {}, input: {}, kind: 'nothing-to-change' },
  {
    title: 'each field to null',
    event: {},
    input: { title: null, start: null, end: null, location: null, description: null },
    kind: 'nothing-to-change',
  },
  {
    title: 'only the account itself as a new guest',
    event: {},
    input: { addGuests: ['Robin@library.example'] },
    kind: 'nothing-to-change',
  },
  {
    title: 'an event that another account organizes',
    event: { organizer: 'boss@example.org', attendees: [{ email: 'robin@library.example' }] },
    input: { title: 'Mine' },
    kind: 'not-organizer',
  },
  {
    title: 'an event with a guest whose address nixie cannot write',
    event: { attendees: [{ email: 'jürgen@example.org' }] },
    input: { title: 'Mine' },
    kind: 'unwritable-guest',
  },
  {
    title: 'an event whose guests Google leaves out',
    event: { attendees: [{ email: 'sam@example.org' }], hiddenGuests: ['kim@example.org'] },
    input: { title: 'Mine' },
    kind: 'unwritable-guest',
  },
])('it refuses to change $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent(row.event);

  ctx.asks.add('google.calendar-change-event');

  const refused = await ctx.change({ eventID, ...row.input });
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'a start without an end', input: { start: '2027-03-02T11:00:00+13:00' } },
  { title: 'a start with a null end', input: { start: '2027-03-02T11:00:00+13:00', end: null } },
  { title: 'a guest whose address is none', input: { addGuests: ['sam@'] } },
  { title: 'a guest to take off whose address is none', input: { removeGuests: ['sam'] } },
])('it refuses $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.asks.add('google.calendar-change-event');

  const refused = await ctx.change({ eventID, ...row.input });
  const cards = await ctx.readCards();

  expect(refused.kind).toBe('invalid');
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it changes an event of a shared calendar that the account owns, and of none that it only writes to', async () => {
  const ctx = await setupTest();

  const owned = 'garden@group.calendar.google.com';
  const shared = 'club@group.calendar.google.com';

  for (const [id, accessRole] of [
    [owned, 'owner'],
    [shared, 'writer'],
  ] as const) {
    ctx.calendar.addCalendar(ctx.address, {
      id,
      summary: id,
      accessRole,
      timeZone: 'Pacific/Auckland',
    });
  }

  const ours = await ctx.showEvent({ summary: 'Weed the beds' }, owned);
  const theirs = await ctx.showEvent({ summary: 'Mow the lawn' }, shared);
  const changed = await ctx.change({ eventID: ours, title: 'Weed the paths' });
  const refused = await ctx.change({ eventID: theirs, title: 'Mow the verge' });

  expect(changed.kind).toBe('done');
  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'not-organizer' } });
});

test('it shows each field before and after, the notes too, and whom Google emails', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    description: 'Bring gloves.',
    attendees: [{ email: 'Sam@Example.org' }],
  });

  ctx.asks.add('google.calendar-change-event');

  await ctx.change({
    eventID,
    title: 'Prune the plums',
    start: '2027-03-02T11:00:00+13:00',
    end: '2027-03-02T12:00:00+13:00',
    description: 'Bring the long ladder.',
  });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence:
            'Change "Prune the pears" on Tue 2 Mar 2027, 09:00 Auckland and email sam@example.org',
          approveLabel: 'Send changes',
          fields: [
            { label: 'Title', value: 'Prune the pears → Prune the plums' },
            {
              label: 'Starts',
              value: 'Tue 2 Mar 2027, 09:00 Auckland → Tue 2 Mar 2027, 11:00 Auckland',
            },
            {
              label: 'Ends',
              value: 'Tue 2 Mar 2027, 10:00 Auckland → Tue 2 Mar 2027, 12:00 Auckland',
            },
            { label: 'Calendar', value: 'robin@library.example' },
            { label: 'Notes before', value: 'Bring gloves.' },
            { label: 'Notes after', value: 'Bring the long ladder.' },
            { label: 'Guests', value: 'sam@example.org' },
            { label: 'Account', value: 'robin@library.example' },
            { label: 'Contacts', value: 'https://www.googleapis.com' },
          ],
        },
      },
    },
  ]);
});

test('it shows the fields that stay with the one value they have', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ location: 'The near row' });

  ctx.asks.add('google.calendar-change-event');

  await ctx.change({ eventID, title: 'Prune the plums' });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Change "Prune the pears" on Tue 2 Mar 2027, 09:00 Auckland',
          approveLabel: 'Change event',
          fields: [
            { label: 'Title', value: 'Prune the pears → Prune the plums' },
            { label: 'Starts', value: 'Tue 2 Mar 2027, 09:00 Auckland' },
            { label: 'Ends', value: 'Tue 2 Mar 2027, 10:00 Auckland' },
            { label: 'Calendar', value: 'robin@library.example' },
            { label: 'Place', value: 'The near row' },
            { label: 'Account', value: 'robin@library.example' },
            { label: 'Contacts', value: 'https://www.googleapis.com' },
          ],
        },
      },
    },
  ]);
});

test('it writes nothing when a guest joined after nixie last read the event', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', {
    attendees: [{ email: 'sam@example.org' }, { email: 'late@example.org' }],
  });

  const refused = await ctx.change({ eventID, title: 'Prune the plums' });

  expect(refused).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('calendar_read_event') },
  });

  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it takes a guest whose address Google now writes in another form for the same one', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', { attendees: [{ email: 'SAM@Example.ORG' }] });

  const changed = await ctx.change({ eventID, title: 'Prune the plums' });

  expect(changed.kind).toBe('done');
});

test('it starts again from the read when the event changes between the read and the write', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  const moved = { count: 0 };

  ctx.google.hooks.onRequest = (request) => {
    if (request.method === 'PATCH' && moved.count === 0) {
      moved.count += 1;

      ctx.calendar.change(ctx.address, 'pears', { location: 'The far row' });
    }

    return Promise.resolve();
  };

  const changed = await ctx.change({ eventID, title: 'Prune the plums' });

  expect(changed.kind).toBe('done');
  expect(ctx.getPears()).toMatchObject({ summary: 'Prune the plums', location: 'The far row' });
  expect(ctx.calendar.emails).toHaveLength(1);
});

test('it emails nobody when a guest joins between the read and the write', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  const joined = { count: 0 };

  ctx.google.hooks.onRequest = (request) => {
    if (request.method === 'PATCH' && joined.count === 0) {
      joined.count += 1;

      ctx.calendar.change(ctx.address, 'pears', {
        attendees: [{ email: 'sam@example.org' }, { email: 'late@example.org' }],
      });
    }

    return Promise.resolve();
  };

  const refused = await ctx.change({ eventID, title: 'Prune the plums' });

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.calendar.emails).toStrictEqual([]);
});

test('it emails the guests once when the answer to the change is lost, also when it takes one off', async () => {
  const ctx = await setupTest();

  const eventID = await ctx.showEvent({
    attendees: [{ email: 'sam@example.org' }, { email: 'lee@example.org' }],
  });

  ctx.loseAnswerTo('PATCH');

  const changed = await ctx.actOverTime('google.calendar-change-event', {
    eventID,
    removeGuests: ['lee@example.org'],
  });

  expect(changed.result).toMatchObject({ kind: 'done', value: { eventID } });

  expect(ctx.calendar.emails.map((email) => email.to)).toStrictEqual([
    'sam@example.org',
    'lee@example.org',
  ]);
});

test('it keeps an older change of its own done after a newer one, by its mark', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  await ctx.change({ eventID, title: 'Prune the plums' });
  await ctx.change({ eventID, title: 'Prune the figs' });

  expect(ctx.getPears().privateProperties['nixie']?.split(',')).toHaveLength(2);
});

test('it refuses an event that is gone', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  ctx.google.answers.set(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events/pears',
    () =>
      Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 }),
  );

  const refused = await ctx.change({ eventID, title: 'Prune the plums' });

  expect(refused).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'Google no longer has this event.' },
  });
});

test('it refuses an event that nixie never showed, before anyone is asked', async () => {
  const ctx = await setupTest();
  const refused = await ctx.change({ eventID: 'nothing', title: 'Prune the plums' });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-item' } });
});
