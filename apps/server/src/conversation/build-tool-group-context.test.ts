import { expect, test } from 'bun:test';
import { buildToolGroupContext } from './build-tool-group-context';

test('it keeps the description of each MCP server that has one, and the owner name', () => {
  expect(
    buildToolGroupContext({
      owner: { name: 'Sam' },
      mcp: {
        servers: {
          tracker: { description: 'Issues and projects' },
          calendar: {},
        },
      },
    }),
  ).toStrictEqual({ ownerName: 'Sam', serverDescriptions: { tracker: 'Issues and projects' } });
});
