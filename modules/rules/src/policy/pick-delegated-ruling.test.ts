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
  ['allow', 'allow', 'allow', 'the assistant: the assistant\nGuest: Guest'],
  ['allow', 'ask', 'ask', 'the assistant: the assistant\nGuest: Guest'],
  ['ask', 'allow', 'ask', 'the assistant: the assistant\nGuest: Guest'],
  ['ask', 'ask', 'ask', 'the assistant: the assistant\nGuest: Guest'],
  ['allow', 'deny', 'deny', 'Guest'],
  ['deny', 'allow', 'deny', 'the assistant'],
  ['ask', 'deny', 'deny', 'Guest'],
  ['deny', 'ask', 'deny', 'the assistant'],
  ['deny', 'deny', 'deny', 'the assistant'],
] as const)(
  'it combines the recipient %s with the caller %s as %s',
  (acting, asking, expected, text) => {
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

    expect(result).toStrictEqual({ kind: expected, reason: { text, credits: [] } });
  },
);

test('it keeps the earliest expiry and drops standing offers on a delegated question', () => {
  const caller = setupTest();
  const input = buildMockPolicyInput();

  const result = pickDelegatedRuling(input, [caller], (request) => ({
    kind: 'ask',
    expiresAtMs: request.actor.id === 'guest' ? 30 : 40,
    reason: { text: 'check', credits: [], detail: { always: {}, answerTakes: 'recent' } },
  }));

  expect(result).toStrictEqual({
    kind: 'ask',
    expiresAtMs: 30,
    reason: {
      text: 'the assistant: check\nGuest: check',
      credits: [],
      detail: { answerTakes: 'recent' },
    },
  });
});

test('it credits a rule that binds both actors once', () => {
  const caller = setupTest();
  const credit = { item: { type: 'rules.rule', id: 'shared' }, version: 2 };
  const input = buildMockPolicyInput();

  const result = pickDelegatedRuling(input, [caller], () => ({
    kind: 'allow',
    reason: { text: 'fine', credits: [credit] },
  }));

  expect(result).toStrictEqual({
    kind: 'allow',
    reason: { text: 'the assistant: fine\nGuest: fine', credits: [credit] },
  });
});
