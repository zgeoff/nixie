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
      isOwnTool: (name: string) => !name.startsWith('tracker.'),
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

test('it lists the group of a server whose tool shares the name of a loaded tool', async () => {
  const lines = await readToolGroups({
    listed: ['call.*'],
    registry: { toolNames: ['call.hang_up'], serverIDs: ['call'], isOwnTool: () => false },
    context: { ownerName: 'Robin', serverDescriptions: { call: 'a phone line' } },
    readHeldBackTools: () => Promise.resolve([]),
  });

  expect(lines).toStrictEqual([{ id: 'call', text: 'a phone line' }]);
});
