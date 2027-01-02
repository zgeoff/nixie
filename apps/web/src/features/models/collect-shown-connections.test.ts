import { expect, test } from 'bun:test';
import { collectShownConnections } from './collect-shown-connections.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';

test('it puts an ended or refused account first, then a sign-in, then one not connected, each by name', () => {
  const signIn = { state: 'waiting', endsAtMs: 1_900_000_000_000, reason: null } as const;

  const shown = collectShownConnections([
    buildMockConnection({ label: 'Yew' }),
    buildMockConnection({ label: 'Ash' }),
    buildMockConnection({ label: 'Birch', state: 'not-connected' }),
    buildMockConnection({ label: 'Cedar', state: 'not-connected', signIn }),
    buildMockConnection({ label: 'Maple', state: 'key-refused' }),
    buildMockConnection({ label: 'Elm', state: 'ended' }),
  ]);

  expect(shown.map((connection) => connection.label)).toStrictEqual([
    'Elm',
    'Maple',
    'Cedar',
    'Birch',
    'Ash',
    'Yew',
  ]);
});
