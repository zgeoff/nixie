import { expect, test } from 'bun:test';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { readDeferredTools } from './read-deferred-tools';

function setupTest() {
  return {
    groups: [{ id: 'phone', text: 'your own number, to read and send texts.' }],
  };
}

test('it lists no group for a run that gives no reader', async () => {
  const groups = await readDeferredTools({
    profile: { profile: buildMockLoopProfile(), credential: null },
  });

  expect(groups).toBeUndefined();
});

test.each([
  {
    row: 'on',
    toolSearch: true,
    expected: [{ id: 'phone', text: 'your own number, to read and send texts.' }],
  },
  { row: 'off', toolSearch: false, expected: undefined },
])('it reads the groups for a loop profile only with tool search $row', async (testCase) => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    profile: {
      profile: buildMockLoopProfile({ toolSearch: testCase.toolSearch }),
      credential: null,
    },
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toStrictEqual(testCase.expected);
});
