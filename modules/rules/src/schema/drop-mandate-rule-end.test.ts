import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropMandateRuleEnd } from './drop-mandate-rule-end.ts';

test('it drops the end from the link of a rule to its mandate', () => {
  const clear = z
    .record(z.string(), z.json())
    .parse(JSON.parse('{"actionID":"action-1","version":1,"expiresAtMs":9}'));

  const payload = { note: 'fern' };

  expect(dropMandateRuleEnd.up({ clear, payload })).toStrictEqual({
    clear: { actionID: 'action-1', version: 1 },
    payload,
  });
});
