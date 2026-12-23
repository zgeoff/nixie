import { expect, test } from 'bun:test';
import { isInTopic } from './is-in-topic.ts';

test.each([
  ['Garden', 'Garden', true],
  ['Garden/Beds', 'Garden', true],
  ['Gardening', 'Garden', false],
])('#isInTopic of %p in %p is %p', (path, topic, expected) => {
  expect(isInTopic(path, topic)).toBe(expected);
});
