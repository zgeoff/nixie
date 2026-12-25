import { expect, test } from 'bun:test';
import { formatTaggedImage } from './format-tagged-image.ts';

test.each([
  ['a registry with a port', 'localhost:5000/shed/nixie', 'localhost:5000/shed/nixie:1.2.3'],
  ['a registry with none', 'ghcr.io/shed/nixie', 'ghcr.io/shed/nixie:1.2.3'],
])(
  'it puts the version between the repository and the digest, on %s',
  (_name, repository, tagged) => {
    const digest = `sha256:${'a'.repeat(64)}`;

    expect(formatTaggedImage(`${repository}@${digest}`, '1.2.3')).toBe(`${tagged}@${digest}`);
  },
);

test.each([
  ['a tag', `ghcr.io/shed/nixie:1.2.2@sha256:${'a'.repeat(64)}`],
  ['no digest', 'ghcr.io/shed/nixie'],
  ['a short digest', 'ghcr.io/shed/nixie@sha256:aa11'],
])('it refuses an image with %s', (_name, ref) => {
  expect(() => formatTaggedImage(ref, '1.2.3')).toThrow();
});
