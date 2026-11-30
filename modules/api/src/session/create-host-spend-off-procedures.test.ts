import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { createHostSpendOffProcedures } from './create-host-spend-off-procedures';

test('#raise answers FEATURE_OFF while the spend feature is off', () => {
  const spend = createRouterClient(createHostSpendOffProcedures());

  expect(spend.raise({ turns: 5 })).rejects.toMatchObject({ code: 'FEATURE_OFF' });
});
