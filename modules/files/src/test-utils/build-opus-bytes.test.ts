import { expect, test } from 'bun:test';
import { buildOpusBytes } from './build-opus-bytes.ts';

test('it builds 2 Ogg pages, the first with the Opus header', () => {
  const text = String.fromCodePoint(...buildOpusBytes({ preSkip: 312, lastGranule: 96_312 }));

  expect([text.split('OggS').length - 1, text.includes('OpusHead')]).toStrictEqual([2, true]);
});
