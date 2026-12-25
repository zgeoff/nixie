import { expect, test } from 'bun:test';
import { toServerAddress } from '../address/to-server-address.ts';
import {
  buildConnectedServer,
  buildOfferedTool,
  buildSignInAccess,
} from '../test-utils/build-connected-server.ts';
import { buildToolVersion } from './build-tool-version.ts';

test('it stays the same through a change of the description of the server and of the sign-in', () => {
  const tool = buildOfferedTool();

  const changed = buildConnectedServer({
    about: 'The new orchard.',
    access: buildSignInAccess({ tokenRef: 'token-2' }),
  });

  expect(buildToolVersion(changed, tool)).toBe(buildToolVersion(buildConnectedServer(), tool));
});

test.each([
  ['other words', { description: 'Fells a tree.' }],
  ['another hint', { hints: { idempotentHint: true } }],
  [
    'another form of an argument that a correction hides',
    { listedInput: { type: 'object', properties: { requestID: { type: 'integer' } } } },
  ],
  ['another input', { inputSchema: { type: 'object', required: ['tree'] } }],
  ['another output', { outputSchema: { type: 'object' } }],
  [
    'a correction',
    {
      correction: {
        changesData: true,
        isUndoable: false,
        destinations: {},
        amount: null,
        content: null,
        repeatKey: null,
        check: null,
      },
    },
  ],
])('it keeps its first part and changes the second for %s', (_name, tool) => {
  const [place, form] = buildToolVersion(buildConnectedServer(), buildOfferedTool()).split('-');
  const changed = buildToolVersion(buildConnectedServer(), buildOfferedTool(tool)).split('-');

  expect([changed[0] === place, changed[1] === form]).toStrictEqual([true, false]);
});

test.each([
  ['another server', { id: 'server-2' }],
  ['another address', { address: toServerAddress('https://meadow.example/mcp', null) }],
  ['another range', { address: toServerAddress('https://orchard.example/mcp', '10.0.0.0/8') }],
])('it changes its first part for %s', (_name, server) => {
  const [place, form] = buildToolVersion(buildConnectedServer(), buildOfferedTool()).split('-');
  const changed = buildToolVersion(buildConnectedServer(server), buildOfferedTool()).split('-');

  expect([changed[0] === place, changed[1] === form]).toStrictEqual([false, true]);
});
