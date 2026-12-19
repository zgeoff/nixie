import { expect, test } from 'bun:test';
import { buildSendKey } from './build-send-key.ts';

test('it builds the same key for the same action and place, and another for another place', () => {
  const keys = [
    buildSendKey('action-1', 0),
    buildSendKey('action-1', 0),
    buildSendKey('action-1', 1),
    buildSendKey('action-2', 0),
  ];

  expect(keys).toStrictEqual(['action-1.0', 'action-1.0', 'action-1.1', 'action-2.0']);
});
