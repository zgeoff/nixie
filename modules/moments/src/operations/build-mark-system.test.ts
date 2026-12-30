import { expect, test } from 'bun:test';
import { parseKept } from '../test-utils/parse-moment-page.ts';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

function setupTest() {
  return startMomentHost();
}

test('it answers a read of a moment another agent kept as for one that does not exist', async () => {
  const ctx = await setupTest();
  const said = await ctx.say('Water at dusk.');
  const kept = await ctx.keep(said, said);
  const read = await ctx.asJuniper('moments.read', { momentID: kept.momentID });
  const found = await ctx.asJuniper('moments.find', {});

  expect([read, found]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-found' } },
    { kind: 'done', value: { moments: [] } },
  ]);
});

test('it lets every agent read a moment that its keeper marks system, but not forget it', async () => {
  const ctx = await setupTest();
  const said = await ctx.say('Water at dusk.');
  const kept = await ctx.keep(said, said);

  await ctx.actAs('home', 'moments.mark-system', {
    items: [{ momentID: kept.momentID, version: 1 }],
    isSystem: true,
  });

  const read = await ctx.asJuniper('moments.read', { momentID: kept.momentID });
  const forgotten = await ctx.asJuniper('moments.forget', { momentID: kept.momentID, version: 1 });

  const unmarked = await ctx.asJuniper('moments.mark-system', {
    items: [{ momentID: kept.momentID, version: 1 }],
    isSystem: false,
  });

  expect([read, forgotten, unmarked]).toMatchObject([
    { kind: 'done', value: { agentID: 'assistant', isSystem: true } },
    { kind: 'refused', refusal: { kind: 'not-own' } },
    { kind: 'refused', refusal: { kind: 'not-own' } },
  ]);
});

test('it tells the conversation of no forget of a moment its agent could not read', async () => {
  const ctx = await setupTest();
  const said = await ctx.post('Water at dusk.', 'plan');
  const kept = await ctx.keepAsJuniper(said);

  const momentID = parseKept(kept).momentID;

  const forgotten = await ctx.you('moments.forget', { momentID, version: 1 });
  const told = await ctx.readTold();

  expect([forgotten.kind, told]).toStrictEqual(['done', []]);
});

test.each(['a linked plant', 'a plant never linked'])(
  'it answers an unlink of %s out of reach as for one that is not linked',
  async (name) => {
    const ctx = await startMomentHost({ isPlantHiddenFromJuniper: true });
    const said = await ctx.say('Water at dusk.');
    const kept = await ctx.keep(said, said);
    const plant = await ctx.plant();

    if (name === 'a linked plant') {
      await ctx.actAs('home', 'moments.link', { momentID: kept.momentID, itemID: plant });
    }

    await ctx.actAs('home', 'moments.mark-system', {
      items: [{ momentID: kept.momentID, version: 1 }],
      isSystem: true,
    });

    const unlinked = await ctx.asJuniper('moments.unlink', {
      momentID: kept.momentID,
      itemID: plant,
    });

    expect(unlinked).toMatchObject({ kind: 'refused', refusal: { kind: 'not-linked' } });
  },
);

test('it refuses a search for items to link by an actor that is no agent', async () => {
  const ctx = await setupTest();
  const found = await ctx.findItemsAsStranger();

  expect(found.kind).toBe('failed');
});
