import { expect, test } from 'bun:test';
import { buildPlaceRules, parsePlace } from '@heynixie/policy/place';
import { buildPolicyCall, buildTestDecisionPoint } from '@heynixie/policy/test-utils';
import { checkSendArguments } from './check-send-arguments';
import { phoneDeclarations } from './phone-declarations';

test.each(['+1234567', '+61455501234', '+123456789012345'])(
  'it reads the to of a send that the checks accept, %s, as a phone place',
  (to) => {
    expect({
      refusal: checkSendArguments({ to, body: 'On my way.' }),
      place: parsePlace(to),
    }).toStrictEqual({ refusal: null, place: { kind: 'phone', e164: to } });
  },
);

test('it reads a send to a number as a phone place, which the place rule at act allows', async () => {
  const rules = buildPlaceRules([
    { key: { kind: 'phone', e164: '+61455501234' }, level: 'act' },
  ]).map((built) => ({ id: built.id, revision: 1, rule: { id: built.id, ...built.rule } }));

  const ctx = buildTestDecisionPoint({ rules, declaration: phoneDeclarations.send });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'phone.send',
      toolList: ['phone.send'],
      args: { to: '+61455501234', body: 'On my way.' },
      destinations: [{ value: '+61455501234' }],
    }),
  );

  expect(decided.decision).toStrictEqual({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'place-act-personal', revision: 1, others: [] },
    destinations: [{ value: '+61455501234' }],
    snapshot: 'snapshot-1',
  });
});
