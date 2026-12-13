import { expect, test } from 'bun:test';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildConnectionListTool } from './build-connection-list-tool';

test('#connection.list reports when the connections service has not started', async () => {
  const tool = buildConnectionListTool(() => null);
  const call = buildMockToolCall({ tool: 'connection.list' });

  const result = await tool.run(call, buildMockToolContext());

  expect(result).toStrictEqual({ status: 'error', message: 'Connections are not ready yet.' });
});
