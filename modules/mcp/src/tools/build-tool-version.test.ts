import { expect, test } from 'bun:test';
import { toServerAddress } from '../address/to-server-address.ts';
import {
  buildConnectedServer,
  buildListedTool,
  buildSignInAccess,
} from '../test-utils/build-connected-server.ts';
import { buildToolVersion } from './build-tool-version.ts';

test('it stays the same through a change of the description of the server and of the sign-in', () => {
  const tool = buildListedTool();

  const changed = buildConnectedServer({
    about: 'The new orchard.',
    access: buildSignInAccess({ tokenRef: 'token-2' }),
  });

  expect(buildToolVersion(changed, tool)).toBe(buildToolVersion(buildConnectedServer(), tool));
});

test.each([
  ['another server', { id: 'server-2' }, {}],
  ['another address', { address: toServerAddress('https://meadow.example/mcp', null) }, {}],
  ['another range', { address: toServerAddress('https://orchard.example/mcp', '10.0.0.0/8') }, {}],
  ['other words', {}, { description: 'Fells a tree.' }],
  ['another hint', {}, { isUndoable: true }],
  ['another input', {}, { inputSchema: { type: 'object', required: ['tree'] } }],
  ['another output', {}, { outputSchema: { type: 'object' } }],
])('it differs for %s', (_name, server, tool) => {
  const before = buildToolVersion(buildConnectedServer(), buildListedTool());

  expect(buildToolVersion(buildConnectedServer(server), buildListedTool(tool))).not.toBe(before);
});
