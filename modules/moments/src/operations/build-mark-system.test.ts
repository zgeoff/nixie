import { expect, test } from 'bun:test';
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
