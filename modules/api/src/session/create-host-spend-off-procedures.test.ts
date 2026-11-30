import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { createHostSpendOffProcedures } from './create-host-spend-off-procedures';

test('#raise answers SPEND_NOT_CONFIGURED while the config sets no spendStop', () => {
  const spend = createRouterClient(createHostSpendOffProcedures());

  expect(spend.raise({ turns: 5 })).rejects.toMatchObject({ code: 'SPEND_NOT_CONFIGURED' });
});
