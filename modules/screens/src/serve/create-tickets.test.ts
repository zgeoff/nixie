import { expect, test } from 'bun:test';
import { createTickets } from './create-tickets.ts';

function setupTest() {
  const tickets = createTickets();
  const screenID = 'scn-hall';

  const toTicket = (sessionID: string, fileID: string) => ({
    sessionID,
    screenID,
    target: {
      kind: 'picture',
      shownID: 'shown-1',
      fileID,
      originalID: fileID,
      isPhoto: false,
    } as const,
  });

  return { tickets, toTicket };
}

test('it gives the same ticket for the same thing, and another to another browser', () => {
  const ctx = setupTest();
  const first = ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-pond'));

  expect([
    ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-pond')) === first,
    ctx.tickets.issue(ctx.toTicket('ses-desk', 'fle-pond')) === first,
    ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-hill')) === first,
    first.length,
  ]).toStrictEqual([true, false, false, 43]);
});

test('it finds what a ticket opens, and nothing for any other text', () => {
  const ctx = setupTest();
  const ticket = ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-pond'));

  expect([ctx.tickets.find(ticket), ctx.tickets.find('guessed')]).toStrictEqual([
    ctx.toTicket('ses-hall', 'fle-pond'),
    null,
  ]);
});

test('it replaces only tickets for the erased file', () => {
  const ctx = setupTest();
  const pond = ctx.toTicket('ses-hall', 'fle-pond');
  const hill = ctx.toTicket('ses-hall', 'fle-hill');
  const first = ctx.tickets.issue(pond);
  const other = ctx.tickets.issue(hill);

  ctx.tickets.removeFile('fle-pond');

  expect(ctx.tickets.find(first)).toBeNull();
  expect(ctx.tickets.issue(pond)).not.toBe(first);
  expect(ctx.tickets.issue(hill)).toBe(other);
});

test('it drops the ticket that was asked for longest ago once it holds 1000', () => {
  const ctx = setupTest();
  const oldest = ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-pond'));
  const kept = ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-hill'));

  ctx.tickets.issue(ctx.toTicket('ses-hall', 'fle-pond'));

  for (let count = 0; count < 999; count += 1) {
    ctx.tickets.issue(ctx.toTicket('ses-hall', `fle-${String(count)}`));
  }

  expect([ctx.tickets.find(oldest) === null, ctx.tickets.find(kept) === null]).toStrictEqual([
    false,
    true,
  ]);
});
