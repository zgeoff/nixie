import { expect, test } from 'bun:test';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { buildMockToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import { readToolGroups } from './read-tool-groups';

function setupTest() {
  const own = buildToolRegistry(
    [
      buildMockToolDefinition({ name: 'memory.recall', loaded: true }),
      buildMockToolDefinition({ name: 'phone.send' }),
      buildMockToolDefinition({ name: 'phone.read' }),
      buildMockToolDefinition({ name: 'gmail.read' }),
      buildMockToolDefinition({ name: 'image.draw' }),
    ],
    testToolTextValues,
  );

  return {
    registry: {
      toolNames: [...own.toolNames, 'tracker.open', 'tracker.close'],
      serverIDs: ['tracker'],
      isOwnTool: own.isOwnTool,
      findTool: own.findTool,
    },
    context: { ownerName: 'Robin', featureGroups: [], serverDescriptions: {} },
    listed: ['memory.recall', 'phone.send', 'phone.read', 'gmail.read', 'image.draw', 'tracker.*'],
  };
}

test('it lists a group for each feature that holds a deferred tool and none for a loaded tool', async () => {
  const ctx = setupTest();

  const lines = await readToolGroups({ ...ctx, readHeldBackTools: () => Promise.resolve([]) });

  expect(lines).toStrictEqual([
    { id: 'phone', text: 'your own number, to read and send texts.' },
    { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
    { id: 'images', text: 'draw, keep and forget pictures.' },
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
    context: {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: { tracker: 'issues and releases' },
    },
    readHeldBackTools: () => Promise.resolve([]),
  });

  expect(lines).toContainEqual({ id: 'tracker', text: 'issues and releases' });
});

test('it lists the group of a server whose tool says the session loads it', async () => {
  const ctx = setupTest();

  const served = buildToolRegistry(
    [buildMockToolDefinition({ name: 'tracker.open', loaded: true })],
    testToolTextValues,
  );

  const lines = await readToolGroups({
    ...ctx,
    listed: ['tracker.*'],
    registry: { ...ctx.registry, findTool: served.findTool },
    readHeldBackTools: () => Promise.resolve([]),
  });

  expect(lines).toStrictEqual([{ id: 'tracker', text: '2 tools' }]);
});
