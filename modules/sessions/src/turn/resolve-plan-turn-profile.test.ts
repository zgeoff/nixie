import { expect, test } from 'bun:test';
import { bindHarness } from '@heynixie/models';
import { buildMockCodexProfile, buildMockLoopProfile } from '@heynixie/models/test-utils';
import { loopTurnProfileSchema } from '@heynixie/wire/loop';
import { buildStubTurnStop } from '../test-utils/build-stub-turn-stop';
import { PlanLoginError } from './plan-login-error';
import { resolvePlanTurnProfile } from './resolve-plan-turn-profile';

function setupTest() {
  const spend = buildStubTurnStop();

  return {
    spend,
    planProfile: buildMockCodexProfile({ id: 'codex-plan', chatgptLogin: true }),
    buildTurnProfile: (profile: ReturnType<typeof buildMockCodexProfile>) =>
      bindHarness(profile).toTurnProfile('kept'),
  };
}

test('it passes a turn profile on an API key profile through unchanged', () => {
  const ctx = setupTest();
  const profile = buildMockCodexProfile({ id: 'codex-key', chatgptLogin: false });
  const turnProfile = ctx.buildTurnProfile(profile);

  expect(resolvePlanTurnProfile({ turnProfile, profile, spend: undefined })).toBe(turnProfile);
});

test('it puts the account and plan of an active login in the turn profile', () => {
  const ctx = setupTest();

  ctx.spend.planLogins.write({
    state: 'read',
    routes: { 'codex-plan': { status: 'active', accountID: 'acct-test-1', planType: 'plus' } },
  });

  const resolved = resolvePlanTurnProfile({
    turnProfile: ctx.buildTurnProfile(ctx.planProfile),
    profile: ctx.planProfile,
    spend: ctx.spend,
  });

  expect(resolved).toMatchObject({
    harness: 'codex',
    chatgptLogin: { accountID: 'acct-test-1', planType: 'plus' },
  });
});

test('it gives a loop turn profile on a ChatGPT plan a credential that the guest frame accepts', () => {
  const ctx = setupTest();

  const profile = buildMockLoopProfile({
    id: 'loop-plan',
    api: 'openai-responses',
    planLogin: true,
  });

  ctx.spend.planLogins.write({
    state: 'read',
    routes: { 'loop-plan': { status: 'active', accountID: 'acct-test-2', planType: 'pro' } },
  });

  const resolved = resolvePlanTurnProfile({
    turnProfile: bindHarness(profile).toTurnProfile('kept'),
    profile,
    spend: ctx.spend,
  });

  expect(loopTurnProfileSchema.parse(resolved).credential).toStrictEqual({
    kind: 'chatgpt_plan',
    accountID: 'acct-test-2',
    planType: 'pro',
  });
});

test.each([
  ['an unreachable gateway', { state: 'unreachable' } as const],
  [
    'a login that needs a login',
    {
      state: 'read',
      routes: {
        'codex-plan': { status: 'needs_login', accountID: 'acct-test-1', planType: 'plus' },
      },
    } as const,
  ],
  ['a route with no entry', { state: 'read', routes: {} } as const],
])('it throws a ChatGPT login error for %s, which waits for the owner', (_name, logins) => {
  const ctx = setupTest();

  ctx.spend.planLogins.write(logins);

  const resolve = () =>
    resolvePlanTurnProfile({
      turnProfile: ctx.buildTurnProfile(ctx.planProfile),
      profile: ctx.planProfile,
      spend: ctx.spend,
    });

  expect(resolve).toThrow(PlanLoginError);
  expect(resolve).toThrow(/model-gateway chatgpt-login/u);
});

test('it fails a plan profile when the server has no spend context', () => {
  const ctx = setupTest();

  expect(() =>
    resolvePlanTurnProfile({
      turnProfile: ctx.buildTurnProfile(ctx.planProfile),
      profile: ctx.planProfile,
      spend: undefined,
    }),
  ).toThrow(PlanLoginError);
});

test('it fails with the reason that the client maps and a wait for the owner', () => {
  const ctx = setupTest();

  const error = new PlanLoginError(ctx.planProfile.id, 'its login is needs_login');

  expect([error.reason, error.isWaitingForOwner, error.records]).toStrictEqual([
    'model_auth.chatgpt_login',
    true,
    [],
  ]);
});
