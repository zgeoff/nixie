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

test('it scrubs a value added after an earlier scrub and a prepare', () => {
  const scrub = createSecretScrub();

  scrub.add('sow-deep-7');
  scrub.scrubText('rows of beans');
  scrub.prepare();
  scrub.add('water/at+dawn');

  expect(scrub.scrubText('a sow-deep-7 b water%2Fat%2Bdawn c')).toBe(
    'a [secret removed] b [secret removed] c',
  );
});

test('it scrubs the first and the last of 300 values', () => {
  const scrub = createSecretScrub();

  for (const index of Array.from({ length: 300 }, (_, at) => at)) {
    scrub.add(`bean-row-${String(index).padStart(3, '0')}`);
  }

  expect(scrub.scrubText('a bean-row-000 b bean-row-299 c bean-row-300')).toBe(
    'a [secret removed] b [secret removed] c bean-row-300',
  );
});

test('it keeps scrubbing earlier escaped forms after long tokens are added', () => {
  const scrub = createSecretScrub();
  const escaped = String.raw`?p=low%26tide%20%22at%22%20dawn!9 {"p":"low&tide \"at\" dawn!9"}`;

  scrub.add('low&tide "at" dawn!9');
  scrub.scrubText(escaped);

  const long = 'turnip-marrow'.repeat(137);

  scrub.add(`0${long}`);
  scrub.add(`1${long}`);

  expect(scrub.scrubText(escaped)).toBe('?p=[secret removed] {"p":"[secret removed]"}');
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

test('it leaves a removed value alone in each of its forms, and scrubs the others', () => {
  const scrub = createSecretScrub();

  scrub.add('water/at+dawn');
  scrub.add('sow-deep-7');
  scrub.remove('water/at+dawn');

  expect(scrub.scrubText('water/at+dawn water%2Fat%2Bdawn sow-deep-7')).toBe(
    'water/at+dawn water%2Fat%2Bdawn [secret removed]',
  );
});

test('it scrubs a removed value again once it is added again', () => {
  const scrub = createSecretScrub();

  scrub.add('sow-deep-7');
  scrub.remove('sow-deep-7');
  scrub.add('sow-deep-7');

  expect(scrub.scrubText('a sow-deep-7')).toBe('a [secret removed]');
});

test('it goes on scrubbing a removed value that the distribution knows itself', () => {
  const scrub = createSecretScrub(new Set(['sow-deep-7']));

  scrub.remove('sow-deep-7');

  expect(scrub.scrubText('a sow-deep-7')).toBe('a [secret removed]');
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

// The leak tests of a settled result. The scrub reads the text of a result, so each row's content
// is the JSON a result keeps.
test.each([
  {
    title: 'cuts a value from a result, down to nested lists and keys',
    content: { text: 'a fake-own-1 b', 'k-fake-own-1': ['fake-own-1', { deep: 'fake-own-1' }] },
    expected:
      '{"text":"a [secret removed] b","k-[secret removed]":["[secret removed]",{"deep":"[secret removed]"}]}',
  },
  {
    title: 'cuts a serial and a PIN that a tool returns as JSON numbers',
    content: { serial: 4_929_111_122_223_333, pin: 581, count: 3, nested: [581] },
    expected:
      '{"serial":[secret removed],"pin":[secret removed],"count":3,"nested":[[secret removed]]}',
  },
  {
    title: 'leaves a text that holds a value shorter than the minimum as it is',
    content: { text: 'pea7 is short' },
    expected: '{"text":"pea7 is short"}',
  },
])('it $title', (row) => {
  const scrub = createSecretScrub();

  scrub.add('fake-own-1');
  scrub.add('4929111122223333');
  scrub.add('pea7');
  scrub.hold('581', 'as-lone-digits');

  expect(scrub.scrubText(JSON.stringify(row.content))).toBe(row.expected);
});

test('it scrubs a held PIN of 3 digits, which no other value of that length is', () => {
  const scrub = createSecretScrub();

  scrub.hold('123', 'as-lone-digits');

  expect(scrub.scrubText('PIN 123, order 41239')).toBe('PIN [secret removed], order 41239');
});

test('it scrubs a held part at any length, and a held value only when it is long enough', () => {
  const scrub = createSecretScrub();

  scrub.hold('7041225', 'as-text');
  scrub.hold('pea7');

  expect(scrub.scrubText('serial 7041225 of pea7')).toBe('serial [secret removed] of pea7');
});

test('it scrubs an added PIN of 3 digits only where it stands alone', () => {
  const scrub = createSecretScrub();

  scrub.add('472', { hide: 'as-lone-digits' });

  expect(scrub.scrubText('PIN 472, order 54721')).toBe('PIN [secret removed], order 54721');
});

test.each([
  { text: 'SENT: ABCD', scrubbed: 'SENT: [secret removed]' },
  {
    text: String.raw`{"note":"code\nABCD\tnow"}`,
    scrubbed: String.raw`{"note":"code\n[secret removed]\tnow"}`,
  },
  { text: 'c=%20ABCD%20now', scrubbed: 'c=%20[secret removed]%20now' },
  { text: '“ABCD”—✓ABCD', scrubbed: '“[secret removed]”—✓[secret removed]' },
  { text: 'code_ABCD', scrubbed: 'code_[secret removed]' },
  { text: 'ABCDE 1ABCD ABCD2 éABCD ABCDé', scrubbed: 'ABCDE 1ABCD ABCD2 éABCD ABCDé' },
])('it scrubs an added PIN of letters only as a whole word, in $text', (row) => {
  const scrub = createSecretScrub();

  scrub.add('ABCD', { hide: 'as-lone-digits' });

  expect(scrub.scrubText(row.text)).toBe(row.scrubbed);
});

test('it keeps the gaps in a text when an added PIN is only spaces', () => {
  const scrub = createSecretScrub();

  scrub.add('  ', { hide: 'as-lone-digits' });

  expect(scrub.scrubText('two  spaces')).toBe('two  spaces');
});

test('it scrubs an added PIN of digits and letters only as a whole word', () => {
  const scrub = createSecretScrub();

  scrub.add('4B', { hide: 'as-lone-digits' });

  expect(scrub.scrubText('gate 4B, bed 4Beans, row 14B')).toBe(
    'gate [secret removed], bed 4Beans, row 14B',
  );
});

test('it leaves words alone that hold a PIN with no digit in it', () => {
  const scrub = createSecretScrub();

  scrub.add('x', { hide: 'as-lone-digits' });

  expect(scrub.scrubText('The next box, at https://x.example')).toBe(
    'The next box, at https://x.example',
  );
});

test('it keeps the mark of a value when one that took its mark is named again', () => {
  const scrub = createSecretScrub();

  scrub.add('orchard-grant', { mark: '[sign-in removed: acc_7k2d]' });
  scrub.add('orchard-token', { sameAs: 'orchard-grant' });

  const before = scrub.scrubText('orchard-token');

  scrub.add('orchard-token', { mark: '[key removed: key_4m9x]' });

  expect([before, scrub.scrubText('orchard-token orchard-grant')]).toStrictEqual([
    '[sign-in removed: acc_7k2d]',
    '[key removed: key_4m9x] [sign-in removed: acc_7k2d]',
  ]);
});

test('it cuts a value from bytes that are no text, and changes no other byte', () => {
  const scrub = createSecretScrub();

  scrub.add('sow-deep-7');

  const scrubbed = scrub.scrubBytes(
    Uint8Array.from([0xff, 0x00, ...Buffer.from('sow-deep-7'), 0xfe]),
  );

  expect(Uint8Array.from(scrubbed)).toStrictEqual(
    Uint8Array.from([0xff, 0x00, ...Buffer.from('[secret removed]'), 0xfe]),
  );
});

test('it gives back the same bytes when they hold no value', () => {
  const scrub = createSecretScrub();
  const bytes = Uint8Array.of(0xff, 0x00, 0xfe);

  scrub.add('sow-deep-7');

  expect(scrub.scrubBytes(bytes)).toBe(bytes);
});
