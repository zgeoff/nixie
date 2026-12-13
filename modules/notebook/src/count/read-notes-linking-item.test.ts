import { expect, test } from 'bun:test';
import { buildMemoryTools } from '@heynixie/memory';
import invariant from 'tiny-invariant';
import { pickText, startTestNotebook } from '../test-utils';

async function setupTest() {
  const ctx = await startTestNotebook();
  const memory = await ctx.seed.item('Tile glaze dries overnight.');

  const read = buildMemoryTools(ctx.memory, {
    clock: ctx.clock,
    defaultZone: 'UTC',
    ownerName: 'the owner',
    readLinkedNotes: ctx.notebook.readLinkedNotes,
  }).find((tool) => tool.name === 'memory.recall');

  invariant(read);

  const recall = async (tools: string[]) => {
    const outcome = await read.run(
      {
        callID: 'c1',
        tool: 'memory.recall',
        input: { itemIDs: [memory.shortID] },
        toolUseID: null,
      },
      {
        callSequence: 4,
        run: {
          thread: 'conversation',
          runID: 'run-1',
          tools,
          model: { model: 'example', profile: 'test' },
        },
      },
    );

    invariant(outcome.status === 'ok');

    return outcome;
  };

  return { ...ctx, recall, target: { memory: memory.shortID } };
}

test('it reveals linked titles and item numbers only to callers with notebook.read and never copies them to the result record', async () => {
  const ctx = await setupTest();

  const created = await ctx.call('notebook.write', {
    title: 'Kiln schedule',
    checklist: [{ text: 'Dry tiles' }, { text: 'Pack tiles' }],
  });

  invariant(created.status === 'ok');

  const note = pickText(created.result['note']);
  const link = { from: { checklist: note, item: 1 }, to: ctx.target, type: 'disputes' };

  await ctx.call('notebook.link', link);
  await ctx.call('notebook.link', { ...link, from: { checklist: note, item: 2 } });

  const read = await ctx.recall(['memory.recall', 'notebook.read']);

  expect(read.result).toMatchObject({
    items: [
      {
        disputedBy: 1,
        notes: [
          { note, item: 1, title: 'Kiln schedule', type: 'disputes' },
          { note, item: 2, title: 'Kiln schedule', type: 'disputes' },
        ],
      },
    ],
  });

  expect(JSON.stringify(read.record)).not.toContain('Kiln schedule');

  const restricted = await ctx.recall(['memory.recall']);

  expect(JSON.stringify(restricted.result)).not.toContain(note);

  await ctx.call('notebook.unlink', link);

  const after = await ctx.recall(['notebook.read']);

  expect(after.result).toMatchObject({ items: [{ notes: [{ note, item: 2 }] }] });
});

test('it shows a note linked to a memory until the note is forgotten', async () => {
  const ctx = await setupTest();

  const created = await ctx.call('notebook.write', {
    title: 'Drying schedule',
    body: 'Test first.',
  });

  invariant(created.status === 'ok');

  const note = pickText(created.result['note']);

  await ctx.call('notebook.link', { from: { note }, to: ctx.target, type: 'cites' });

  const linked = await ctx.recall(['notebook.read']);

  expect(linked.result).toMatchObject({
    items: [{ notes: [{ note, title: 'Drying schedule', type: 'cites' }] }],
  });

  await ctx.forget({ note, by: 'user' });

  const forgotten = await ctx.recall(['notebook.read']);

  expect(JSON.stringify(forgotten.result)).not.toContain(note);
});
