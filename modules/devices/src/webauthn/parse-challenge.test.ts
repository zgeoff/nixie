import { expect, test } from 'bun:test';
import { parseChallenge } from './parse-challenge.ts';

test('it reads the challenge that a response answers, also when the rest of it is missing', () => {
  const clientDataJSON = Buffer.from(JSON.stringify({ challenge: 'c-1' })).toString('base64url');

  expect(parseChallenge({ response: { clientDataJSON } })).toBe('c-1');
});

test.each([
  ['no base64', { response: { clientDataJSON: '%%' } }],
  ['no JSON', { response: { clientDataJSON: Buffer.from('seeds').toString('base64url') } }],
  ['no challenge', { response: { clientDataJSON: Buffer.from('{}').toString('base64url') } }],
  ['no client data', { response: {} }],
  ['no response', 'tap'],
])('it answers null for evidence with %s', (_title, evidence) => {
  expect(parseChallenge(evidence)).toBeNull();
});
