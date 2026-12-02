import { expect, test } from 'bun:test';
import { buildKeptResponses } from './build-kept-responses';

test('it adds a tool use to the response it came in', () => {
  const responses = [
    { key: 'turn:msg_1', toolUseIDs: ['toolu_1'] },
    { key: 'turn:msg_2', toolUseIDs: ['toolu_2'] },
  ];

  expect(buildKeptResponses(responses, 'turn:msg_1', 'toolu_3')).toStrictEqual([
    { key: 'turn:msg_1', toolUseIDs: ['toolu_1', 'toolu_3'] },
    { key: 'turn:msg_2', toolUseIDs: ['toolu_2'] },
  ]);
});

test('it keeps the 8 newest responses when a ninth arrives', () => {
  const responses = Array.from({ length: 8 }, (_, index) => ({
    key: `turn:msg_${String(index + 1)}`,
    toolUseIDs: [`toolu_${String(index + 1)}`],
  }));

  expect(
    buildKeptResponses(responses, 'turn:msg_9', 'toolu_9').map((response) => response.key),
  ).toStrictEqual([
    'turn:msg_2',
    'turn:msg_3',
    'turn:msg_4',
    'turn:msg_5',
    'turn:msg_6',
    'turn:msg_7',
    'turn:msg_8',
    'turn:msg_9',
  ]);
});
