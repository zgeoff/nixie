import { expect, test } from 'bun:test';
import { rememberInput } from './remember-input.ts';

test('it trims the text, the gist and the topic, and keeps the case of the topic', () => {
  expect(
    rememberInput.parse({
      text: '  Likes rain  ',
      subject: 'owner',
      gist: ' weather ',
      topic: ' Home/Garden ',
      sourceIDs: [{ type: 'letters.letter', id: 'a' }],
    }),
  ).toMatchObject({ text: 'Likes rain', gist: 'weather', topic: 'Home/Garden' });
});

test('it counts an emoji as one character of the gist and the topic', () => {
  const parsed = rememberInput.safeParse({
    text: 'Likes rain',
    subject: 'owner',
    gist: '🌧'.repeat(80),
    topic: '🏠'.repeat(40),
    sourceIDs: [{ type: 'letters.letter', id: 'a' }],
  });

  expect(parsed.success).toBe(true);
});

test('it says how to work out an end time such as until Friday', () => {
  expect(rememberInput.shape.until.description).toContain(
    'a named day, such as until Friday, at the end of the next such day',
  );
});

test.each([
  { name: 'an end time that is not a whole number', input: { until: 1.5 } },
  { name: 'empty text', input: { text: '   ' } },
  {
    name: 'a source with no feature in its type',
    input: { sourceIDs: [{ type: 'letter', id: 'a' }] },
  },
  {
    name: 'sources in place of sourceIDs',
    input: { sources: [{ type: 'letters.letter', id: 'a' }] },
  },
  {
    name: 'six triggers',
    input: { triggers: Array.from({ length: 6 }, (_unused, index) => `t${index}`) },
  },
  { name: 'no source', input: { sourceIDs: [] } },
  { name: 'a gist of two lines', input: { gist: 'weather\nrain' } },
  { name: 'a gist over 80 characters', input: { gist: 'g'.repeat(81) } },
  { name: 'a topic over 40 characters', input: { topic: 't'.repeat(41) } },
  { name: 'an empty topic', input: { topic: ' ' } },
  { name: 'a field the tool does not take', input: { eventIDs: [] } },
])('it refuses $name', (row) => {
  const parsed = rememberInput.safeParse({
    text: 'Likes rain',
    subject: 'owner',
    gist: 'weather',
    topic: 'home',
    sourceIDs: [{ type: 'letters.letter', id: 'a' }],
    ...row.input,
  });

  expect(parsed.success).toBe(false);
});
