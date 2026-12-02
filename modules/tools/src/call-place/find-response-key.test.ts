import { expect, test } from 'bun:test';
import { findResponseKey } from './find-response-key';

test.each([
  ['toolu_2', 'turn:msg_1'],
  ['toolu_3', 'turn:msg_2'],
  ['toolu_9', null],
])('it finds the response of the tool use %s', (toolUseID, expected) => {
  const responses = [
    { key: 'turn:msg_1', toolUseIDs: ['toolu_1', 'toolu_2'] },
    { key: 'turn:msg_2', toolUseIDs: ['toolu_3'] },
  ];

  expect(findResponseKey(responses, toolUseID)).toBe(expected);
});
