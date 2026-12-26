import { expect, test } from 'bun:test';
import { parseNotesPlace } from './parse-notes-place.ts';

test('it reads a place that a page of notes gave', () => {
  expect(parseNotesPlace('412.3')).toStrictEqual({ seq: 412, part: 3 });
});

test.each(['', '412', '0.1', '412.0', '412.3 ', '9999999999999999.1'])(
  'it reads no place in "%s"',
  (text) => {
    expect(parseNotesPlace(text)).toBeNull();
  },
);
