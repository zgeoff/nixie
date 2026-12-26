import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { StandInRequest } from '../types.ts';
import { createStandInCalendar } from './create-stand-in-calendar.ts';

function setupTest() {
  const calendar = createStandInCalendar();
  const account = 'robin@library.example';

  calendar.seed(account, {
    id: 'pears',
    summary: 'Prune the pears',
    start: '2027-03-02T09:00:00+13:00',
    end: '2027-03-02T10:00:00+13:00',
    attendees: [{ email: 'sam@example.org' }, { email: 'kim@gmail.com' }],
  });

  const ask = async (
    method: string,
    path: string,
    options: { query?: Record<string, string>; ifMatch?: string; json?: unknown } = {},
  ) => {
    const ifMatch = options.ifMatch;

    const headers = new Headers();

    if (ifMatch !== undefined) {
      headers.set('if-match', ifMatch);
    }

    const request: StandInRequest = {
      method,
      address: `https://www.googleapis.com/calendar/v3/calendars/primary/events${path}`,
      query: new URLSearchParams(options.query),
      headers,
      body: JSON.stringify(options.json ?? {}),
      account,
    };

    const found = calendar.api(request);

    invariant(found !== null, 'the calendar answers the request');

    const reply = await found.answer();
    const text = await reply.text();

    const body: unknown = text === '' ? null : JSON.parse(text);

    return { status: reply.status, body };
  };

  return {
    calendar,
    account,
    ask,
    newEvent: {
      id: 'abc12',
      start: { dateTime: '2027-03-03T09:00:00Z' },
      end: { dateTime: '2027-03-03T10:00:00Z' },
      attendees: [{ email: 'sam@example.org' }],
    },
  };
}

test('it makes one event for one ID, also once the event is cancelled', async () => {
  const ctx = setupTest();

  const made = await ctx.ask('POST', '', { query: { sendUpdates: 'all' }, json: ctx.newEvent });
  const again = await ctx.ask('POST', '', { query: { sendUpdates: 'all' }, json: ctx.newEvent });

  await ctx.ask('DELETE', '/abc12', { query: { sendUpdates: 'none' } });

  const third = await ctx.ask('POST', '', { query: { sendUpdates: 'all' }, json: ctx.newEvent });

  expect([made.status, again.status, third.status]).toStrictEqual([200, 409, 409]);

  expect(ctx.calendar.emails).toStrictEqual([
    { to: 'sam@example.org', eventID: 'abc12', about: 'invited' },
  ]);
});

test('it refuses an ID with a letter that Google does not take', async () => {
  const ctx = setupTest();

  const made = await ctx.ask('POST', '', { json: { ...ctx.newEvent, id: 'xyz12' } });

  expect(made.status).toBe(400);
});

test.each([
  { mode: 'all', mailed: ['sam@example.org', 'kim@gmail.com'] },
  { mode: 'none', mailed: [] },
  { mode: null, mailed: ['sam@example.org'] },
])('it emails $mailed for sendUpdates $mode', async (row) => {
  const ctx = setupTest();

  await ctx.ask('PATCH', '/pears', {
    query: row.mode === null ? {} : { sendUpdates: row.mode },
    json: { summary: 'Prune the plums' },
  });

  expect(ctx.calendar.emails.map((email) => email.to)).toStrictEqual([...row.mailed]);
});

test('it changes nothing for an etag that is no longer the latest', async () => {
  const ctx = setupTest();
  const etag = ctx.calendar.getEvent(ctx.account, 'pears').etag;

  const first = await ctx.ask('PATCH', '/pears', { ifMatch: etag, json: { summary: 'One' } });
  const second = await ctx.ask('PATCH', '/pears', { ifMatch: etag, json: { summary: 'Two' } });
  const removed = await ctx.ask('DELETE', '/pears', { ifMatch: etag });

  expect([first.status, second.status, removed.status]).toStrictEqual([200, 412, 412]);
  expect(ctx.calendar.getEvent(ctx.account, 'pears').summary).toBe('One');
});

test('it replaces the whole list of attendees', async () => {
  const ctx = setupTest();

  await ctx.ask('PATCH', '/pears', { json: { attendees: [{ email: 'lee@example.org' }] } });

  expect(ctx.calendar.getEvent(ctx.account, 'pears').attendees).toStrictEqual([
    { email: 'lee@example.org' },
  ]);
});

test('it drops a private property with a long key and cuts a long value, and says neither', async () => {
  const ctx = setupTest();

  const changed = await ctx.ask('PATCH', '/pears', {
    json: {
      extendedProperties: { private: { ['k'.repeat(45)]: 'lost', short: 'v'.repeat(1025) } },
    },
  });

  expect(changed.status).toBe(200);

  expect(ctx.calendar.getEvent(ctx.account, 'pears').privateProperties).toStrictEqual({
    short: 'v'.repeat(1024),
  });
});

test('it still reads an event that is cancelled, lists it no more, and cancels it once', async () => {
  const ctx = setupTest();

  const removed = await ctx.ask('DELETE', '/pears');
  const again = await ctx.ask('DELETE', '/pears');
  const read = await ctx.ask('GET', '/pears');
  const listed = await ctx.ask('GET', '');

  expect([removed.status, again.status]).toStrictEqual([204, 410]);
  expect(read.body).toMatchObject({ status: 'cancelled' });
  expect(listed.body).toMatchObject({ items: [] });
});

test('it lists what ends after the start of the range and begins before its end', async () => {
  const ctx = setupTest();

  const during = await ctx.ask('GET', '', {
    query: { timeMin: '2027-03-02T09:30:00+13:00', timeMax: '2027-03-02T09:45:00+13:00' },
  });

  const after = await ctx.ask('GET', '', { query: { timeMin: '2027-03-02T10:00:00+13:00' } });

  expect(during.body).toMatchObject({ items: [{ id: 'pears' }] });
  expect(after.body).toMatchObject({ items: [] });
});

test('it can give an empty page that names a next one', async () => {
  const ctx = setupTest();

  ctx.calendar.settings.emptyPages = 1;

  const first = await ctx.ask('GET', '');
  const second = await ctx.ask('GET', '', { query: { pageToken: 'page-1' } });

  expect(first.body).toMatchObject({ items: [], nextPageToken: 'page-1' });
  expect(second.body).toMatchObject({ items: [{ id: 'pears' }] });
});
