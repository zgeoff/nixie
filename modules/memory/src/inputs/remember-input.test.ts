import { expect, test } from 'bun:test';
import { rememberInput } from './remember-input.ts';

test('it trims the text and gist, and lowers the topic', () => {
  expect(
    rememberInput.parse({
      text: '  Likes rain  ',
      subject: 'owner',
      gist: ' weather ',
      topic: 'Home/Garden',
    }),
  ).toMatchObject({ text: 'Likes rain', gist: 'weather', topic: 'home/garden' });
});

test.each([
  { name: 'an end time that is not a whole number', input: { until: 1.5 } },
  { name: 'empty text', input: { text: '   ' } },
  {
    name: 'a from with no feature in its type',
    input: { from: [{ type: 'letter', id: 'a' }] },
  },
  { name: 'sources in place of from', input: { sources: [{ type: 'letters.letter', id: 'a' }] } },
  {
    name: 'eleven triggers',
    input: { triggers: Array.from({ length: 11 }, (_unused, index) => `t${index}`) },
  },
  { name: 'a field the tool does not take', input: { eventIDs: [] } },
])('it refuses $name', (row) => {
  const parsed = rememberInput.safeParse({ text: 'Likes rain', subject: 'owner', ...row.input });

  expect(parsed.success).toBe(false);
});
