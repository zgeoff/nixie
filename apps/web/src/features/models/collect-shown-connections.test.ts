import { expect, test } from 'bun:test';
import { collectShownConnections } from './collect-shown-connections.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';

test('it puts a connection that ended or refused its key first, then connected connections', () => {
  const shown = collectShownConnections([
    buildMockConnection({ connectionID: 'meadow', state: 'ended' }),
    buildMockConnection({ connectionID: 'pond', state: 'not-connected' }),
    buildMockConnection({ connectionID: 'orchard', state: 'connected' }),
    buildMockConnection({ connectionID: 'shed', state: 'key-refused' }),
  ]);

  expect(shown.map((connection) => connection.connectionID)).toStrictEqual([
    'meadow',
    'shed',
    'orchard',
    'pond',
  ]);
});
