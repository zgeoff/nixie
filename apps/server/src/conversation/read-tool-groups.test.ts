import { expect, test } from 'bun:test';
import { readToolGroups } from './read-tool-groups';

function setupTest() {
  return {
    registry: {
      toolNames: [
        'memory.recall',
        'phone.send',
        'phone.read',
        'gmail.read',
        'tracker.open',
        'tracker.close',
        'image.draw',
      ],
      serverIDs: ['tracker'],
    },
    context: { ownerName: 'Robin', serverDescriptions: {} },
    listed: ['memory.recall', 'phone.send', 'phone.read', 'gmail.read', 'image.draw', 'tracker.*'],
  };
}

test('it lists a group for each feature that holds a deferred tool and none for a loaded tool', async () => {
  const ctx = setupTest();

  const lines = await readToolGroups({ ...ctx, readHeldBackTools: () => Promise.resolve([]) });

  expect(lines).toStrictEqual([
    { id: 'phone', text: 'your own number, to read and send texts.' },
    { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
    { id: 'images', text: 'draw pictures and keep them.' },
    { id: 'tracker', text: '2 tools' },
  ]);
});

test('it leaves out the group of a tool that no step lists for now', async () => {
  const ctx = setupTest();

  const lines = await readToolGroups({
    ...ctx,
    readHeldBackTools: () => Promise.resolve(['gmail.read']),
  });

  expect(lines.map((line) => line.id)).toStrictEqual(['phone', 'images', 'tracker']);
});

test('it uses the description that the config gives a server', async () => {
  const ctx = setupTest();

  const lines = await readToolGroups({
    ...ctx,
    context: { ownerName: 'Robin', serverDescriptions: { tracker: 'issues and releases' } },
    readHeldBackTools: () => Promise.resolve([]),
  });

  expect(lines).toContainEqual({ id: 'tracker', text: 'issues and releases' });
});
