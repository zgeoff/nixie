import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it links an item to a moment and takes the link away, and neither counts as an edit', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  const link = { momentID: kept.momentID, itemID: plant };

  await ctx.actAs('home', 'moments.link', link);

  const linked = await ctx.read(kept.momentID);

  await ctx.you('moments.unlink', link);

  const unlinked = await ctx.read(kept.momentID);

  expect([linked, unlinked]).toMatchObject([
    { version: 1, editedAtMs: null, items: [{ subject: plant }] },
    { version: 1, editedAtMs: null, items: [] },
  ]);
});

test('it gives the short ID and the words of a linked item to you alone', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  await ctx.actAs('home', 'moments.link', { momentID: kept.momentID, itemID: plant });

  const yours = await ctx.read(kept.momentID, { reader: 'you' });
  const own = await ctx.read(kept.momentID, { reader: 'home' });
  const tasks = await ctx.read(kept.momentID, { reader: 'plan' });

  expect([yours.items, own.items, tasks.items]).toStrictEqual([
    [{ subject: plant, shortID: 'pla_fern', words: 'A shady fern' }],
    [{ subject: plant, shortID: null, words: null }],
    [{ subject: plant, shortID: null, words: null }],
  ]);
});

test('it refuses a second link, a link that is not there, and an item that is not there', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  const link = { momentID: kept.momentID, itemID: plant };

  const missing = await ctx.you('moments.unlink', link);

  await ctx.you('moments.link', link);

  const again = await ctx.you('moments.link', link);

  const unknown = await ctx.you('moments.link', {
    ...link,
    itemID: { type: 'garden.plant', id: 'none' },
  });

  expect([missing, again, unknown]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-linked' } },
    { kind: 'refused', refusal: { kind: 'already-linked' } },
    { kind: 'refused', refusal: { kind: 'no-such-item' } },
  ]);
});

test('it keeps the link once the item is forgotten, live and after a rebuild', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  await ctx.you('moments.link', { momentID: kept.momentID, itemID: plant });
  await ctx.you('garden.pull', { plant });

  const live = await ctx.read(kept.momentID);

  await ctx.rebuild();

  const rebuilt = await ctx.read(kept.momentID);

  expect(live.items).toMatchObject([{ subject: plant, shortID: null }]);
  expect(rebuilt.items).toStrictEqual(live.items);
});

test('it closes the card of a held link once you made the same link', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  const input = { momentID: kept.momentID, itemID: plant };

  await ctx.holdForUser('home', 'moments.link', input);
  await ctx.you('moments.link', input);

  const open = await ctx.readOpenQuestions();

  expect(open).toStrictEqual([]);
});
