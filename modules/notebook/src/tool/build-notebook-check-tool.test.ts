import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { pickText, startTestNotebook } from '../test-utils';

async function setupTest() {
  const ctx = await startTestNotebook({ settings: { checkReasonRepeats: 2 } });

  const write = async (title: string) => {
    const outcome = await ctx.call('notebook.write', { title, body: 'Body.' });

    invariant(outcome.status === 'ok');

    return pickText(outcome.result['note']);
  };

  return { ...ctx, write };
}

test('it leaves notes connected only by a body mention in the client orphan list', async () => {
  const ctx = await setupTest();
  const named = await ctx.write('Harbour');
  const written = await ctx.call('notebook.write', { title: 'Map', body: `See note ${named}.` });

  invariant(written.status === 'ok');

  const check = await ctx.notebook.readClientCheck(true);

  expect(check.orphans.map((entry) => entry.note).toSorted()).toStrictEqual(
    [named, pickText(written.result['note'])].toSorted(),
  );
});

test('it ignores standalone notes and repeated reasons while reporting a broken link', async () => {
  const ctx = await setupTest();

  await ctx.write('Solo');

  const from = await ctx.write('Trail map');
  const gone = await ctx.write('Old crossing');

  const targets = [await ctx.write('Summit'), await ctx.write('Ridge'), await ctx.write('Gully')];

  for (const note of targets) {
    await ctx.call('notebook.link', {
      from,
      to: { note },
      type: 'related',
      reason: 'Along the route',
    });
  }

  await ctx.call('notebook.link', { from, to: { note: gone }, type: 'cites' });
  await ctx.forget({ note: gone, version: 1 });

  const outcome = await ctx.call('notebook.check', {});

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { dangling: [{ from, to: { note: gone }, type: 'cites' }], danglingCount: 1 },
    record: { danglingCount: 1 },
  });
});

test('it reports no link to a retired note as dangling', async () => {
  const ctx = await setupTest();
  const from = await ctx.write('From');
  const to = await ctx.write('To');

  await ctx.call('notebook.link', { from, to: { note: to }, type: 'cites' });
  await ctx.call('notebook.retire', { note: to });

  const outcome = await ctx.call('notebook.check', {});

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { dangling: [], danglingCount: 0 },
    record: { danglingCount: 0 },
  });
});

test('it returns the first 50 broken links in edit order and counts all of them', async () => {
  const ctx = await setupTest();
  const to = await ctx.write('Archive');

  const notes: string[] = [];

  for (let count = 0; count < 51; count += 1) {
    const from = await ctx.write(`Page ${String(count)}`);

    notes.push(from);

    await ctx.call('notebook.link', { from, to: { note: to }, type: 'cites' });

    ctx.clock.advance(60_000);
  }

  const [oldest] = notes;

  invariant(oldest !== undefined);

  const edited = await ctx.call('notebook.edit', {
    note: oldest,
    version: 1,
    changes: [{ find: 'Body.', replace: 'Revised.' }],
  });

  expect(edited.status).toBe('ok');

  await ctx.forget({ note: to, version: 1 });

  const outcome = await ctx.call('notebook.check', {});

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      dangling: notes.slice(1).map((from) => ({ from, to: { note: to }, type: 'cites' })),
      danglingCount: 51,
    },
    record: { danglingCount: 51 },
  });
});
