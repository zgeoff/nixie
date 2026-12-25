import { expect, test } from 'bun:test';
import { buildToneBytes } from './build-tone-bytes.ts';

test('it builds two bytes for each sample, that rise and fall', () => {
  const samples = new Int16Array(buildToneBytes(20).buffer);

  expect({
    count: samples.length,
    first: samples[0],
    isLoud: Math.max(...samples) > 5000,
  }).toStrictEqual({ count: 480, first: 0, isLoud: true });
});
