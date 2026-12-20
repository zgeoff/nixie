import { expect, test } from 'bun:test';
import { createSecretScrub } from './create-secret-scrub.ts';

test('it scrubs every value added, in each of its forms', () => {
  const scrub = createSecretScrub();

  scrub.add('sow-deep-7');
  scrub.add('water/at+dawn');

  expect(scrub.scrubText('a sow-deep-7 b water%2Fat%2Bdawn c')).toBe(
    'a [secret removed] b [secret removed] c',
  );
});

test('it leaves text alone before any value is added', () => {
  const scrub = createSecretScrub();

  expect(scrub.scrubText('sow-deep-7')).toBe('sow-deep-7');
});

test('it ignores an empty value', () => {
  const scrub = createSecretScrub();

  scrub.add('');

  expect(scrub.scrubText('rows of beans')).toBe('rows of beans');
});

test.each([
  {
    title: 'a value of 7 characters',
    value: 'sow-dee',
    text: 'a sow-dee b',
    expected: 'a sow-dee b',
  },
  {
    title: 'a value of 8 characters',
    value: 'sow-deep',
    text: 'a sow-deep b',
    expected: 'a [secret removed] b',
  },
])('it scrubs $title only when it reaches a minimum of 8', (row) => {
  const scrub = createSecretScrub();

  scrub.add(row.value);

  expect(scrub.scrubText(row.text)).toBe(row.expected);
});

test('it leaves words alone that hold a value shorter than the minimum', () => {
  const scrub = createSecretScrub();

  scrub.add('ab');

  expect(scrub.scrubText('the table has a cab and a crab; abc')).toBe(
    'the table has a cab and a crab; abc',
  );
});

test('it scrubs a held value until it is released', () => {
  const scrub = createSecretScrub();
  const release = scrub.hold('beetroot-key');
  const during = scrub.scrubText('the beetroot-key');

  release();

  const after = scrub.scrubText('the beetroot-key');

  expect([during, after]).toStrictEqual(['the [secret removed]', 'the beetroot-key']);
});

test('it keeps a value known while another hold of the same one lasts', () => {
  const scrub = createSecretScrub();
  const release = scrub.hold('beetroot-key');

  scrub.hold('beetroot-key');

  release();

  expect(scrub.scrubText('the beetroot-key')).toBe('the [secret removed]');
});

test('it scrubs a held card code of 3 digits, which no other value of that length is', () => {
  const scrub = createSecretScrub();

  scrub.hold('123', 'security-code');

  expect(scrub.scrubText('code 123, order 41239')).toBe('code [secret removed], order 41239');
});
