import { expect, test } from 'bun:test';
import { buildReconnectPath } from './build-reconnect-path';

test.each([
  { connection: 'workmail', path: '/settings/connections/workmail' },
  { connection: undefined, path: '/settings/connections' },
])('#buildReconnectPath gives $path for the connection $connection', (row) => {
  expect(buildReconnectPath(row.connection)).toBe(row.path);
});
