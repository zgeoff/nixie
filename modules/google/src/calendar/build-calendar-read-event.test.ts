import { expect, test } from 'bun:test';
import { startCalendarHost } from '../test-utils/calendar/start-calendar-host.ts';

async function setupTest() {
  const host = await startCalendarHost();

  return {
    ...host,
    read: (eventID: string) => host.act('google.calendar-read-event', { eventID }),
  };
}

test('it reads an event as it is now, with its notes', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ description: 'Bring gloves.' });

  ctx.calendar.change(ctx.address, 'pears', { summary: 'Prune the plums' });

  const read = await ctx.read(eventID);

  expect(read).toMatchObject({
    kind: 'done',
    value: { eventID, title: 'Prune the plums', notes: 'Bring gloves.', isNotesCut: false },
  });
});

test('it cuts long notes at 20,000 characters and says so', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ description: 'n'.repeat(20_001) });
  const read = await ctx.read(eventID);

  expect(read).toMatchObject({
    kind: 'done',
    value: { notes: 'n'.repeat(20_000), isNotesCut: true },
  });
});

test('it lets a change through after a guest joined, once nixie has read the event again', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent({ attendees: [{ email: 'sam@example.org' }] });

  ctx.calendar.change(ctx.address, 'pears', {
    attendees: [{ email: 'sam@example.org' }, { email: 'late@example.org' }],
  });

  await ctx.read(eventID);

  const changed = await ctx.act('google.calendar-change-event', { eventID, title: 'Plums' });

  expect(changed.kind).toBe('done');
  expect(ctx.impacts.at(-1)).toMatchObject({ reaches: ['sam@example.org', 'late@example.org'] });
});

test('it still shows an event that somebody cancelled', async () => {
  const ctx = await setupTest();
  const eventID = await ctx.showEvent();

  ctx.calendar.change(ctx.address, 'pears', { status: 'cancelled' });

  const read = await ctx.read(eventID);

  expect(read).toMatchObject({ kind: 'done', value: { status: 'cancelled' } });
});

test('it refuses an event that nixie never showed', async () => {
  const ctx = await setupTest();
  const refused = await ctx.read('nothing');

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-item' } });
});
