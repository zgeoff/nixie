import { expect, test } from 'bun:test';
import { createSecretScrub } from './create-secret-scrub.ts';

test('it cuts every value added, in each of its forms', () => {
  const scrub = createSecretScrub({ minChars: 8 });

  scrub.add('sow-deep-7');
  scrub.add('water/at+dawn');

  expect(scrub.scrubText('a sow-deep-7 b water%2Fat%2Bdawn c')).toBe(
    'a [secret removed] b [secret removed] c',
  );
});

test('it leaves text alone before any value is added', () => {
  const scrub = createSecretScrub({ minChars: 8 });

  expect(scrub.scrubText('sow-deep-7')).toBe('sow-deep-7');
});

test('it ignores an empty value', () => {
  const scrub = createSecretScrub({ minChars: 8 });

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
])('it cuts $title only when it reaches a minimum of 8', (row) => {
  const scrub = createSecretScrub({ minChars: 8 });

  scrub.add(row.value);

  expect(scrub.scrubText(row.text)).toBe(row.expected);
});

test('it leaves words alone that hold a value shorter than the minimum', () => {
  const scrub = createSecretScrub({ minChars: 8 });

  scrub.add('ab');

  expect(scrub.scrubText('the table has a cab and a crab; abc')).toBe(
    'the table has a cab and a crab; abc',
  );
});

test('it cuts a held value until it is released', () => {
  const scrub = createSecretScrub({ minChars: 8 });
  const release = scrub.hold('beetroot-key');
  const during = scrub.scrubText('the beetroot-key');

  release();

  const after = scrub.scrubText('the beetroot-key');

  expect([during, after]).toStrictEqual(['the [secret removed]', 'the beetroot-key']);
});

test('it keeps a value known while another hold of the same one lasts', () => {
  const scrub = createSecretScrub({ minChars: 8 });
  const release = scrub.hold('beetroot-key');

  scrub.hold('beetroot-key');

  release();

  expect(scrub.scrubText('the beetroot-key')).toBe('the [secret removed]');
});
