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

test.each([
  { title: 'HTML', secret: 'tea&', text: 'pw=tea&amp;' },
  { title: 'JSON', secret: 'tea\\', text: String.raw`pw=tea\\` },
  { title: 'a URL', secret: 'tea%', text: 'pw=tea%25' },
])('it dots out whole a password whose last character is escaped for $title', (row) => {
  expect(redactSecretText(row.text, [row.secret])).toBe('pw=••••••••');
});

test.each([
  { title: 'with each escape of one character in another case', text: 'pw=caf%C3%a9' },
  { title: 'with the hex digits of one escape in mixed case', text: 'pw=caf%c3%A9' },
  { title: 'form-encoded, with a plus for the space', text: 'pw=caf%C3%a9+au+lait' },
])('it dots out a password with a multi-byte character $title', (row) => {
  expect(redactSecretText(row.text, ['café au lait', 'café'])).toBe('pw=••••••••');
});

test.each([
  { title: 'alone', text: 'code 581 is wrong', expected: 'code •••••••• is wrong' },
  {
    title: 'inside a longer number',
    text: 'total 15817.00 for 5812',
    expected: 'total 15817.00 for 5812',
  },
  { title: 'fully percent-encoded', text: 'cvc=%35%38%31&x=1', expected: 'cvc=••••••••&x=1' },
  { title: 'with one digit encoded', text: 'cvc=5%381&x=1', expected: 'cvc=••••••••&x=1' },
  { title: 'in encoded quotes', text: 'q=%22581%22', expected: 'q=%22••••••••%22' },
  { title: 'after an encoded space', text: 'note=code%20581', expected: 'note=code%20••••••••' },
  {
    title: 'encoded inside a longer encoded number',
    text: 'n=%31%35%38%31%37',
    expected: 'n=%31%35%38%31%37',
  },
])('it dots out a card code of 3 digits $title', (row) => {
  expect(redactSecretText(row.text, ['581'])).toBe(row.expected);
});
