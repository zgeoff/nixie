import { expect, test } from 'bun:test';
import { buildValueForms } from './build-value-forms.ts';
import { scrubText } from './scrub-text.ts';

function setupTest() {
  return { value: "fake-key/with+chars=1 (x)!'*" };
}

test.each([
  ['as it is', (value: string) => `a ${value} b`],
  ['URL-encoded', (value: string) => `a ${encodeURIComponent(value)} b`],
  [
    'URL-encoded with lower-case hex',
    (value: string) =>
      `a ${encodeURIComponent(value).replaceAll(/%[\dA-F]{2}/gu, (escape) => escape.toLowerCase())} b`,
  ],
  [
    'URL-encoded with the bare characters escaped',
    () => 'a fake-key%2Fwith%2Bchars%3D1%20%28x%29%21%27%2A b',
  ],
  ['in form encoding', () => "a fake-key%2Fwith%2Bchars%3D1+(x)!'* b"],
  [
    'URL-encoded with every character escaped',
    () =>
      'a %66%61%6b%65%2d%6B%65%79%2f%77%69%74%68%2B%63%68%61%72%73%3d%31%20%28%78%29%21%27%2A b',
  ],
  ['URL-encoded with only some letters escaped', () => "a fak%65-key%2Fwith%2Bchars%3D1+(x)!'* b"],
  ['URL-encoded with mixed-case hex', () => "a fake-key%2fwith%2Bchars%3d1%20(x)%21'%2a b"],
])('it scrubs the value %s', (_name, build) => {
  const ctx = setupTest();
  const text = build(ctx.value);

  expect(scrubText(text, buildValueForms(ctx.value))).toBe('a [secret removed] b');
});

test('it scrubs a short value with spaces around it as a header sends it', () => {
  expect(scrubText('a leek b', buildValueForms(' leek  '))).toBe('a [secret removed] b');
});

test('it scrubs a value with spaces around it as a header sends it', () => {
  const forms = buildValueForms('  violet-moonstone ');

  expect(
    ['a violet-moonstone b', 'a%20violet-moonstone%20b'].map((text) => scrubText(text, forms)),
  ).toStrictEqual(['a [secret removed] b', 'a%20[secret removed]%20b']);
});

test.each([0, 1, 2])(
  'it scrubs the value in base64 text after %i bytes of prefix',
  (prefixBytes) => {
    const ctx = setupTest();
    const text = Buffer.from(`${'x'.repeat(prefixBytes)}${ctx.value}-tail`).toString('base64');

    expect(scrubText(text, buildValueForms(ctx.value))).toContain('[secret removed]');
  },
);

test.each([0, 1, 2])(
  'it scrubs a1-byte value in base64 text after %i bytes of prefix',
  (prefixBytes) => {
    const text = Buffer.from(`${'?'.repeat(prefixBytes)}x`).toString('base64');

    expect(scrubText(text, buildValueForms('x'))).toContain('[secret removed]');
  },
);

test.each([0, 1, 2])(
  'it scrubs a4-byte value in base64 text after %i bytes of prefix',
  (prefixBytes) => {
    const text = Buffer.from(`${'x'.repeat(prefixBytes)}ab12-tail`).toString('base64');

    expect(scrubText(text, buildValueForms('ab12'))).toContain('[secret removed]');
  },
);

test.each(['base64', 'base64url'] as const)(
  'it scrubs a value whose %s holds the last 2 characters of its alphabet',
  (encoding) => {
    const text = Buffer.from('garden>>>???>>>').toString(encoding);

    expect(scrubText(`a ${text} b`, buildValueForms('garden>>>???>>>'))).toBe(
      'a [secret removed] b',
    );
  },
);

test('it scrubs the value in URL-safe base64 text', () => {
  const ctx = setupTest();
  const text = Buffer.from(`user:${ctx.value}`).toString('base64url');

  expect(scrubText(text, buildValueForms(ctx.value))).toContain('[secret removed]');
});

test('it holds no form of an empty value', () => {
  expect(buildValueForms('')).toStrictEqual([]);
});

test.each([
  ['HTML-escaped', 'a <b> &amp; "q" \'s\' c', 'a &lt;b&gt; &amp;amp; &quot;q&quot; &#39;s&#39; c'],
  ['JSON-escaped', String.raw`say "hi"\now`, String.raw`say \"hi\"\\now`],
])('it scrubs the value %s', (_name, value, escaped) => {
  expect(scrubText(`a ${escaped} b`, buildValueForms(value))).toBe('a [secret removed] b');
});

test.each([
  { name: 'in fours with spaces', text: '4000 0012 3456 7899' },
  { name: 'in fours with hyphens', text: '4000-0012-3456-7899' },
  { name: 'with no-break spaces', text: '4000\u00A00012\u00A03456\u00A07899' },
  { name: 'with dots', text: '4000.0012.3456.7899' },
  { name: 'as a form encodes it', text: 'n=4000+0012%203456%207899' },
  { name: 'in one run as base64', text: Buffer.from('4000001234567899').toString('base64') },
])('it finds a long run of digits $name', (row) => {
  const scrubbed = scrubText(row.text, buildValueForms('4000001234567899'));

  expect(scrubbed).toContain('[secret removed]');
});

test.each([
  { name: 'no-break spaces', gap: '\u00A0' },
  { name: 'tabs', gap: '\t' },
])('it finds the bare digits of a number stored with $name', (row) => {
  const stored = ['4000', '0012', '3456', '7899'].join(row.gap);

  expect(scrubText('card 4000001234567899', buildValueForms(stored))).toBe('card [secret removed]');
});

test.each([
  { name: 'rounds', digits: '6200001234567890123' },
  { name: 'strips of leading zeros', digits: '0012345678901234' },
])('it finds a long run of digits that a JSON number $name', (row) => {
  const text = String(Number(row.digits));

  expect(scrubText(text, buildValueForms(row.digits))).toBe('[secret removed]');
});

test.each([
  { name: 'as it is', text: 'grün-"key"' },
  { name: 'escaped for JSON', text: String.raw`grün-\"key\"` },
])('it finds a value whose bytes a header gives as one character each, $name', (row) => {
  const text = Buffer.from(row.text).toString('latin1');

  expect(scrubText(text, buildValueForms('grün-"key"'))).toBe('[secret removed]');
});

test.each([
  { text: 'PIN 123.', scrubbed: 'PIN [secret removed].' },
  { text: 'c=%3123', scrubbed: 'c=[secret removed]' },
  { text: 'order 412399', scrubbed: 'order 412399' },
])('it scrubs a PIN only where it stands alone, in $text', (row) => {
  const scrubbed = scrubText(row.text, buildValueForms('123', 'as-lone-digits'));

  expect(scrubbed).toBe(row.scrubbed);
});

test.each([
  { name: 'a record', pin: '472', id: '7c1e472a-90bd-4f16-8a2c-d35be0f6a1bc' },
  {
    name: 'a record with a group that is the PIN',
    pin: '4821',
    id: '7c1ea2fa-4821-4f16-8a2c-d35be0f6a1bc',
  },
  {
    name: 'a record that ends in the PIN',
    pin: '472',
    id: '7c1ea2fa-90bd-4f16-8a2c-d35be0f6a472',
  },
  { name: 'a record named in short, PIN first', pin: '472', id: 'nte_472k' },
  { name: 'a record named in short, PIN last', pin: '472', id: 'nte_k472' },
  { name: 'a mail', pin: '472', id: '18f472ab90cd3e5f' },
  { name: 'a mail in capitals', pin: '472', id: '18F472AB90CD3E5F' },
  { name: 'a record in capitals', pin: '472', id: '7C1E472A-90BD-4F16-8A2C-D35BE0F6A1BC' },
  { name: 'a record with its underscore escaped', pin: '472', id: 'nte%5F472k' },
  {
    name: 'a record with its hyphens escaped',
    pin: '472',
    id: '7c1e472a%2D90bd%2D4f16%2D8a2c%2Dd35be0f6a1bc',
  },
])('it leaves the ID of $name whole when it holds the digits of a PIN', (row) => {
  const forms = buildValueForms(row.pin, 'as-lone-digits');

  const texts = [
    row.id,
    `Opened ${row.id}.`,
    `https://orchard.test/beds/${row.id}/rows`,
    `next=%2Fbeds%2F${row.id}%2Frows`,
    `{"id":"${row.id}"}`,
    `Opened “${row.id}”—see «${row.id}»…`,
  ];

  expect(texts.map((text) => scrubText(text, forms))).toStrictEqual(texts);
});

test.each([
  { text: 'PIN472', scrubbed: 'PIN[secret removed]' },
  { text: 'pin-472', scrubbed: 'pin-[secret removed]' },
  { text: 'pin_472', scrubbed: 'pin_[secret removed]' },
  { text: '472USD', scrubbed: '[secret removed]USD' },
  { text: 'c=%34%37%32', scrubbed: 'c=[secret removed]' },
  { text: '{"pin":"472"}', scrubbed: '{"pin":"[secret removed]"}' },
  { text: 'Planted0930PIN472Edit', scrubbed: 'Planted0930PIN[secret removed]Edit' },
  { text: 'nte_472k 472', scrubbed: 'nte_472k [secret removed]' },
  { text: 'nte_472k-472', scrubbed: 'nte_472k-[secret removed]' },
  { text: 'abcdef472', scrubbed: 'abcdef[secret removed]' },
  { text: '%23472deadbeef', scrubbed: '%23[secret removed]deadbeef' },
  { text: '%2523472deadbeef', scrubbed: '%2523472deadbeef' },
  { text: '%25F472deadbeef', scrubbed: '%25F[secret removed]deadbeef' },
  { text: 'abc_472x%41', scrubbed: 'abc_[secret removed]x%41' },
  { text: 'abc_472x%2541', scrubbed: 'abc_[secret removed]x%2541' },
  { text: '%41bc_472x', scrubbed: '%41bc_[secret removed]x' },
  { text: 'éabc_472x', scrubbed: 'éabc_[secret removed]x' },
  { text: 'abc_472xé', scrubbed: 'abc_[secret removed]xé' },
  { text: 'AbCdEf472aBcDeF', scrubbed: 'AbCdEf[secret removed]aBcDeF' },
  { text: 'abcdef012347%32', scrubbed: 'abcdef012347%32' },
  { text: 'abcdefabcd47%32', scrubbed: 'abcdefabcd[secret removed]' },
])('it still scrubs a PIN that no whole ID holds, in $text', (row) => {
  const scrubbed = scrubText(row.text, buildValueForms('472', 'as-lone-digits'));

  expect(scrubbed).toBe(row.scrubbed);
});

test('it scrubs a PIN of 4 digits that is all of a short ID after its prefix', () => {
  const scrubbed = scrubText('pin_4821', buildValueForms('4821', 'as-lone-digits'));

  expect(scrubbed).toBe('pin_[secret removed]');
});

test.each([
  { pin: '47 2', text: 'PIN 47 2.' },
  { pin: '(47)2', text: 'PIN (47)2.' },
  { pin: '4.72', text: 'PIN 4.72.' },
  { pin: '47é2', text: 'PIN 47é2.' },
])('it scrubs the PIN $pin, which holds more than digits, as it is written', (row) => {
  const scrubbed = scrubText(row.text, buildValueForms(row.pin, 'as-lone-digits'));

  expect(scrubbed).toBe('PIN [secret removed].');
});

test('it never takes a short value for lone digits, so it still finds its base64', () => {
  const header = `Basic ${Buffer.from('garden:4821').toString('base64')}`;
  const scrubbed = scrubText(header, buildValueForms('4821'));

  expect(scrubbed).not.toBe(header);
});

test('it looks for nothing of a text that logs never hide', () => {
  const forms = buildValueForms('09/30', 'never');

  expect(forms).toStrictEqual([]);
});
