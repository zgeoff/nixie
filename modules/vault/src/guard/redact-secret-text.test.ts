import { expect, test } from 'bun:test';
import { redactSecretText } from './redact-secret-text';

test.each([
  { title: 'as it is', text: 'GET /join?pw=Ab#c$d+e', expected: 'GET /join?pw=••••••••' },
  {
    title: 'fully percent-encoded',
    text: 'GET /join?pw=Ab%23c%24d%2Be',
    expected: 'GET /join?pw=••••••••',
  },
  {
    title: 'with only some characters encoded',
    text: 'GET /join?pw=Ab%23c$d%2be',
    expected: 'GET /join?pw=••••••••',
  },
  {
    title: 'in a different password',
    text: 'GET /join?pw=Ab%23c$d+f',
    expected: 'GET /join?pw=Ab%23c$d+f',
  },
])('it dots out a password $title', (row) => {
  expect(redactSecretText(row.text, ['Ab#c$d+e'])).toBe(row.expected);
});
