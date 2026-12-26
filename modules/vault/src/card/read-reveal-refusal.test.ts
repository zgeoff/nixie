import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it shows and forgets no card while the wallet is off, and keeps the card', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();
  const card = await ctx.readEntry(entryID);
  const you = await ctx.restart({ takesCards: false });
  const shown = await you.actByName('secrets.reveal', { ref: card?.refs[0] });
  const forgotten = await you.actByName('vault.forget', { entryID });
  const read = await you.act('vault.read-entries', {});

  const message = 'A card takes no change while the wallet is off.';

  expect({ shown, forgotten, read }).toMatchObject({
    shown: { kind: 'refused', refusal: { kind: 'withheld', message } },
    forgotten: { kind: 'refused', refusal: { kind: 'cards-off', message } },
    read: { kind: 'done', value: { entries: [{ entryID, label: 'Blue card' }] } },
  });
});

test('it offers no key to reveal a locked card while the wallet is off', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();

  await ctx.lockEntry(entryID);

  const card = await ctx.readEntry(entryID);

  const ref = card?.refs[0] ?? '';

  const before = await ctx.readRevealNeeds(ref);

  await ctx.restart({ takesCards: false });

  const after = await ctx.readRevealNeeds(ref);

  expect({ before, after }).toMatchObject({ before: { opens: expect.anything() }, after: null });
});

test('it still shows and forgets a password while the wallet is off', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const entry = await ctx.readEntry(entryID);
  const you = await ctx.restart({ takesCards: false });
  const shown = await you.actByName('secrets.reveal', { ref: entry?.refs[0] });
  const forgotten = await you.actByName('vault.forget', { entryID });

  expect({ shown, forgotten }).toMatchObject({
    shown: { kind: 'done', value: { value: 'low-tide-at-dawn' } },
    forgotten: { kind: 'done' },
  });
});
