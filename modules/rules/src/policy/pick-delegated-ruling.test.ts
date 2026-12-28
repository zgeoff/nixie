import { expect, test } from 'bun:test';
import type { PolicyInput, Ruling } from '@heynixie/kernel';
import { buildMockPolicyInput } from '../test-utils/build-mock-policy-input.ts';
import { pickDelegatedRuling } from './pick-delegated-ruling.ts';

function setupTest() {
  return {
    actor: { id: 'guest', label: 'Guest' },
    cause: [{ type: 'desk.line', id: 'invitation' }],
  };
}

test.each([
  ['allow', 'allow', 'allow'],
  ['allow', 'ask', 'ask'],
  ['ask', 'allow', 'ask'],
  ['ask', 'ask', 'ask'],
  ['allow', 'deny', 'deny'],
  ['deny', 'allow', 'deny'],
  ['ask', 'deny', 'deny'],
  ['deny', 'ask', 'deny'],
  ['deny', 'deny', 'deny'],
] as const)('it combines the recipient %s with the caller %s as %s', (acting, asking, expected) => {
  const caller = setupTest();
  const input = buildMockPolicyInput();

  const judge = (request: PolicyInput): Ruling => {
    const isCaller = request.actor.id === caller.actor.id;
    const cause = isCaller ? caller.cause : input.cause;

    expect(request.cause).toStrictEqual(cause);

    const kind = isCaller ? asking : acting;
    const reason = { text: request.actor.label, credits: [] };

    return { kind, reason };
  };

  const result = pickDelegatedRuling(input, [caller], judge);

  expect(result.kind).toBe(expected);
});

test('it keeps the earliest expiry and drops standing offers on a delegated question', () => {
  const caller = setupTest();
  const input = buildMockPolicyInput();

  const result = pickDelegatedRuling(input, [caller], (request) => ({
    kind: 'ask',
    expiresAtMs: request.actor.id === 'guest' ? 30 : 40,
    reason: { text: 'check', credits: [], detail: { always: {}, answerTakes: 'recent' } },
  }));

  expect(result).toMatchObject({ kind: 'ask', expiresAtMs: 30 });
  expect(result.reason.detail).toStrictEqual({ answerTakes: 'recent' });
});

test('it credits a rule that binds both actors once', () => {
  const caller = setupTest();
  const credit = { item: { type: 'rules.rule', id: 'shared' }, version: 2 };
  const input = buildMockPolicyInput();

  const result = pickDelegatedRuling(input, [caller], () => ({
    kind: 'allow',
    reason: { text: 'fine', credits: [credit] },
  }));

  expect(result.reason.credits).toStrictEqual([credit]);
});
