import { expect, test } from 'bun:test';
import { controlRoutes } from './control-routes.ts';

test('#addReply rejects a reminder due past the dates that JavaScript holds', () => {
  const reply = {
    text: 'The reminder is set.',
    reminder: { name: 'Bees', note: 'Check the bees', inMinutes: 1_000_000_000_000 },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(false);
});

test('#addReply takes a rule for named agents', () => {
  const reply = {
    text: 'The rule waits for you.',
    ruleWrite: { name: 'no mail', ruling: 'deny', effects: ['mail.send'], agents: ['agn_4t9q'] },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(true);
});

test.each([
  { name: 'no time', time: {} },
  { name: 'both a time and a schedule', time: { inMinutes: 5, schedule: { repeat: {} } } },
])('#addReply rejects a reminder with $name', (row) => {
  const reply = {
    text: 'The reminder is set.',
    reminder: { name: 'Bees', note: 'Check the bees', ...row.time },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(false);
});
