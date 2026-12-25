import { expect, test } from 'bun:test';
import { buildRuleChangePayload } from './build-rule-change-payload.ts';

test('it says that the import left the list out, and keeps who changed the rule and why', () => {
  const payload = buildRuleChangePayload({
    sequence: 6,
    changeID: 'c-1',
    ruleID: 'place-blocked',
    changedBy: 'owner',
    reason: 'Removed a place from the blocked rule',
    hasRule: true,
  });

  expect(payload).toStrictEqual({
    changeID: 'c-1',
    ruleID: 'place-blocked',
    changedBy: 'owner',
    reason: 'Removed a place from the blocked rule',
    isListLeftOut: true,
  });
});

test('it keeps a change that removed the rule apart from one whose list was left out', () => {
  const payload = buildRuleChangePayload({
    sequence: 6,
    changeID: 'c-1',
    ruleID: 'place-blocked-personal',
    changedBy: 'nixie',
    reason: 'Removed a place from the blocked rule',
    hasRule: false,
  });

  expect(payload).toStrictEqual({
    changeID: 'c-1',
    ruleID: 'place-blocked-personal',
    changedBy: 'nixie',
    reason: 'Removed a place from the blocked rule',
    ruleHash: null,
    sentence: null,
  });
});

test.each(['No more mail from sam@shop.example', 'added a place to the blocked rule', ''])(
  'it drops the reason %j, which could name a place',
  (reason) => {
    const payload = buildRuleChangePayload({
      sequence: 6,
      changeID: 'c-1',
      ruleID: 'place-blocked',
      changedBy: 'owner',
      reason,
      hasRule: true,
    });

    expect(payload).toStrictEqual({
      changeID: 'c-1',
      ruleID: 'place-blocked',
      changedBy: 'owner',
      isListLeftOut: true,
    });
  },
);
