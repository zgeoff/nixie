import { expect, test } from 'bun:test';
import { buildAnswerGuest } from './build-answer-guest.ts';

test('it builds a program that holds both messages', () => {
  const script = new TextDecoder().decode(buildAnswerGuest({ links: [] }, 'Tides'));

  expect(script).toInclude(String.raw`["{\"links\":[]}","Tides"]`);
});
