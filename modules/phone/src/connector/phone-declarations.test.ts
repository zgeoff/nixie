import { expect, test } from 'bun:test';
import { parsePlace } from '@heynixie/policy/place';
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

test('it reads a send to a number as a phone place, which a stored place-act-personal rule allows as an ordinary allow rule', async () => {
  const rules = [
    {
      id: 'place-act-personal',
      revision: 1,
      rule: {
        id: 'place-act-personal',
        outcome: 'allow' as const,
        effects: ['send' as const],
        destinations: ['+61455501234'],
      },
    },
  ];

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
