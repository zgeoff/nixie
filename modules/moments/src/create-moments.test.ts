import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import { parseKept, parseMomentPage } from './test-utils/parse-moment-page.ts';
import { startMomentHost } from './test-utils/start-moment-host.ts';

async function setupTest() {
  const ctx = await startMomentHost({ resultsKeptMs: 1000 });

  return {
    ...ctx,
    keep: async (first: SubjectRef, last: SubjectRef, title = 'Water', threadID = 'home') => {
      const kept = await ctx.actAs(threadID, 'moments.keep', { first, last, title });

      return parseKept(kept);
    },
    read: async (momentID: string, threadID = 'home') => {
      const read = await ctx.actAs(threadID, 'moments.read', { momentID, include: 'all' });

      return parseMomentPage(read);
    },
  };
}

test('it reads a kept tool use whole after the result it was copied from expired', async () => {
  const ctx = await setupTest();
  const first = await ctx.post('How is the bean bed?');
  const look = await ctx.look('the bean bed');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(first, last);

  ctx.clock.advance(5000);

  await ctx.host().runWorker('kernel.result-expiry');

  const action = await ctx.host().readActionPayloads(look.id);
  const page = await ctx.read(kept.momentID);

  expect({ expired: action.settled?.kind, entries: page.entries }).toMatchObject({
    expired: 'erased',
    entries: [
      { who: 'user', text: 'How is the bean bed?' },
      { name: 'garden_look', input: '{"bed":"the bean bed"}', result: 'the bean bed is dry' },
      { who: 'assistant', text: 'It is dry.' },
    ],
  });
});

test('it loses the words of a kept tool use once its action is forgotten, and keeps its name', async () => {
  const ctx = await setupTest();
  const look = await ctx.look('the bean bed');
  const kept = await ctx.keep(look, look);

  await ctx.you().act('kernel.forget', { subject: { type: 'kernel.action', id: look.id } });

  const page = await ctx.read(kept.momentID);

  expect(page.entries).toMatchObject([
    { name: 'garden_look', outcome: 'done', input: null, result: null },
  ]);
});
