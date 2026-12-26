import { expect, test } from 'bun:test';
import { parseFetchAnswer } from './parse-fetch-answer.ts';

test.each([
  { format: 1, askedAtMs: 1700, outcome: 'fetched', fileNames: ['kettle'] },
  { format: 1, askedAtMs: 1700, outcome: 'failed', failure: 'no keys' },
] as const)('it reads an answer that $outcome', (answer) => {
  expect(parseFetchAnswer(JSON.stringify(answer))).toStrictEqual(answer);
});

test.each([
  ['an answer cut short', '{"format":1,'],
  ['one with no outcome', '{"format":1,"askedAtMs":1700}'],
])('it reads nothing from %s', (_name, text) => {
  expect(parseFetchAnswer(text)).toBeNull();
});
