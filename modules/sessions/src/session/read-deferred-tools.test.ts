import { expect, test } from 'bun:test';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import { readDeferredTools } from './read-deferred-tools';

function setupTest() {
  return {
    groups: [{ id: 'phone', text: 'your own number, to read and send texts.' }],
    claudeProfile: buildMockTurnFrame({ profile: { requestRewrite: null } }).profile,
    outsideClaudeProfile: buildMockTurnFrame({
      profile: { requestRewrite: { providerPin: null } },
    }).profile,
  };
}

test('it reads the groups for a Claude profile', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    turnProfile: ctx.claudeProfile,
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toStrictEqual(ctx.groups);
});

test('it reads no groups for a profile outside Claude, because every tool loads in full', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({
    turnProfile: ctx.outsideClaudeProfile,
    readToolGroups: () => Promise.resolve(ctx.groups),
  });

  expect(groups).toBeUndefined();
});

test('it lists no group for a run that gives no reader', async () => {
  const ctx = setupTest();

  const groups = await readDeferredTools({ turnProfile: ctx.claudeProfile });

  expect(groups).toBeUndefined();
});
