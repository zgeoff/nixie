import { expect, test } from 'bun:test';
import { toPinnedImage } from './to-pinned-image.ts';

test.each([
  {
    title: 'names an image after the start of its digest, so another digest gets another name',
    ref: `registry.example.test/guest@sha256:0123456789abcdef${'0'.repeat(48)}`,
    name: 'nixie-model-guest-0123456789ab',
  },
  {
    title: 'keeps the bare name of an image with no digest, which the runtime refuses',
    ref: 'registry.example.test/guest:latest',
    name: 'nixie-model-guest',
  },
])('it $title', (row) => {
  const image = toPinnedImage('nixie-model-guest', row.ref);

  expect(image).toStrictEqual({ name: row.name, ref: row.ref });
});
