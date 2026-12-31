import { expect, test } from 'bun:test';
import { controlRoutes } from './control-routes.ts';

test('#addReply takes a rule for named agents', () => {
  const reply = {
    text: 'The rule waits for you.',
    ruleWrite: { name: 'no mail', ruling: 'deny', effects: ['mail.send'], agents: ['agn_4t9q'] },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(true);
});
