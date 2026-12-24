import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it writes your note in place of the one before, and leaves the title and the reflections', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message, { title: 'The dry bed' });

  const target = { momentID: kept.momentID };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1, text: 'It was dry.' });
  await ctx.you('moments.note', { ...target, version: 2, text: 'Still true.' });

  ctx.clock.advance(4000);

  await ctx.you('moments.note', { ...target, version: 3, text: 'Still true in winter.' });

  const page = await ctx.read(kept.momentID);

  expect(page).toMatchObject({
    version: 4,
    title: 'The dry bed',
    note: { text: 'Still true in winter.', atMs: 4000 },
    reflections: [{ text: 'It was dry.' }],
  });
});

test('it refuses a note that says what the one before says', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: 'Still true.' });

  const again = await ctx.you('moments.note', {
    momentID: kept.momentID,
    version: 2,
    text: 'Still true.',
  });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'unchanged' } });
});
