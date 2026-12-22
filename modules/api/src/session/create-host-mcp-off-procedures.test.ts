import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { createHostMcpOffProcedures } from './create-host-mcp-off-procedures';

function setupTest() {
  return { mcp: createRouterClient(createHostMcpOffProcedures()) };
}

test('#notices answers FEATURE_OFF while the mcp feature is off', async () => {
  const ctx = setupTest();

  await expect(ctx.mcp.notices({ limit: 10 })).rejects.toMatchObject({
    code: 'FEATURE_OFF',
  });
});

test('#allow answers FEATURE_OFF while the mcp feature is off', async () => {
  const ctx = setupTest();

  await expect(ctx.mcp.allow({ tool: 'item_get' })).rejects.toMatchObject({
    code: 'FEATURE_OFF',
  });
});
