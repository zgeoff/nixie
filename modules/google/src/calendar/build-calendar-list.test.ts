import { expect, test } from 'bun:test';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

test("it lists the calendars, and calls the account's own one primary", async () => {
  const ctx = await startCalendarHost();

  ctx.calendar.addCalendar(ctx.address, {
    id: 'garden@group.calendar.google.com',
    summary: 'Garden',
    accessRole: 'writer',
    timeZone: 'Europe/Oslo',
  });

  const listed = await ctx.act('google.calendar-list');

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      calendars: [
        { calendarID: 'primary', name: 'robin@library.example', access: 'owner' },
        {
          calendarID: 'garden@group.calendar.google.com',
          name: 'Garden',
          access: 'writer',
          timeZone: 'Europe/Oslo',
        },
      ],
      hasMore: false,
    },
  });
});

test('it leaves out a calendar whose ID nixie could not put in a request', async () => {
  const ctx = await startCalendarHost();

  ctx.calendar.addCalendar(ctx.address, {
    id: '../<b>@example.org',
    summary: 'Odd',
    accessRole: 'reader',
    timeZone: 'Europe/Oslo',
  });

  const listed = await ctx.act('google.calendar-list');

  expect(listed).toMatchObject({
    kind: 'done',
    value: { calendars: [{ calendarID: 'primary' }] },
  });

  expect(listed).not.toHaveProperty('value.calendars.1');
});
