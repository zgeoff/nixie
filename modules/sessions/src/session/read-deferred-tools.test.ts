import { expect, test } from 'bun:test';
import { buildMockLoopProfile, buildMockModelProfile } from '@heynixie/models/test-utils';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import { readDeferredTools } from './read-deferred-tools';

function setupTest() {
  return {
    groups: [{ id: 'phone', text: 'your own number, to read and send texts.' }],
    claudeProfile: buildMockTurnFrame({ profile: { requestRewrite: null } }).profile,
    outsideClaudeProfile: buildMockTurnFrame({
      profile: { requestRewrite: { providerPin: null } },
    }).profile,
    loopTurnProfile: {
      harness: 'loop' as const,
      api: 'anthropic-messages' as const,
      model: 'claude-test-1',
      baseURL: 'https://broker.example.org',
      effort: 'medium' as const,
      cacheLifetime: 'short' as const,
      credential: { kind: 'api_key' as const },
    },
  };
}

test('it reads the groups for a Claude profile', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    profile: { profile: buildMockModelProfile(), credential: null },
    turnProfile: ctx.claudeProfile,
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toStrictEqual(ctx.groups);
});

test('it reads no groups for a profile outside Claude, because every tool loads in full', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    profile: { profile: buildMockModelProfile(), credential: null },
    turnProfile: ctx.outsideClaudeProfile,
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toBeUndefined();
});

test('it lists no group for a run that gives no reader', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    profile: { profile: buildMockModelProfile(), credential: null },
    turnProfile: ctx.claudeProfile,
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
    turnProfile: ctx.loopTurnProfile,
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toStrictEqual(testCase.expected);
});
