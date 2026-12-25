import { expect, test } from 'bun:test';
import { buildV1ServerSQL } from './build-v1-server-sql.ts';

test('it gives each server a row and a tool, after the tables of v1', () => {
  const kinds = buildV1ServerSQL([{ serverID: 'orchard' }]).map((line) =>
    line.split(' ').slice(0, 3).join(' '),
  );

  expect(kinds).toStrictEqual([
    'create table mcp_servers',
    'create table mcp_tools',
    'create table mcp_tool_forms',
    'insert into mcp_servers',
    'insert into mcp_tools',
  ]);
});
