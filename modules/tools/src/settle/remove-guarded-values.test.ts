import { expect, test } from 'bun:test';
import { buildGuardedForms } from '@heynixie/egress/credential';
import { removeGuardedValues } from './remove-guarded-values';
import type { Settled } from './types';

function setupTest() {
  const base: Settled = {
    outcome: 'result',
    actionID: null,
    sources: { text: 'untrusted' },
    content: { text: 'plain' },
    reply: { kind: 'typed', result: { text: 'plain' }, images: [] },
  };

  return { base };
}

test('it returns the settled result as it is when nixie holds no value', () => {
  const ctx = setupTest();
  const settled = ctx.base;

  expect(removeGuardedValues(settled, [])).toBe(settled);
});

test('it cuts a value from the content and the typed reply, down to nested lists and keys', () => {
  const ctx = setupTest();

  const settled: Settled = {
    ...ctx.base,
    content: { text: 'a fake-own-1 b', 'k-fake-own-1': ['fake-own-1', { deep: 'fake-own-1' }] },
    reply: {
      kind: 'typed',
      result: { text: 'a fake-own-1 b', count: 3, flag: true, none: null },
      images: [],
    },
  };

  const cut = removeGuardedValues(
    settled,
    buildGuardedForms([{ value: 'fake-own-1', kind: 'text', marker: '[secret removed]' }], 8),
  );

  expect([cut.content, cut.reply]).toStrictEqual([
    {
      text: 'a [secret removed] b',
      'k-[secret removed]': ['[secret removed]', { deep: '[secret removed]' }],
    },
    {
      kind: 'typed',
      result: { text: 'a [secret removed] b', count: 3, flag: true, none: null },
      images: [],
    },
  ]);
});

test('it cuts a value from the text of a text reply', () => {
  const ctx = setupTest();

  const settled: Settled = {
    ...ctx.base,
    reply: { kind: 'text', text: 'oops fake-own-2', isError: true },
  };

  expect(
    removeGuardedValues(
      settled,
      buildGuardedForms([{ value: 'fake-own-2', kind: 'text', marker: '[secret removed]' }], 8),
    ).reply,
  ).toStrictEqual({
    kind: 'text',
    text: 'oops [secret removed]',
    isError: true,
  });
});

test('it cuts a value from each attachment and keeps an attachment that holds none', () => {
  const ctx = setupTest();

  const holder = new Uint8Array(Buffer.from('out: fake-own-3\n'));
  const clean = new Uint8Array(Buffer.from('nothing'));

  const cut = removeGuardedValues(
    { ...ctx.base, attachments: [holder, clean] },
    buildGuardedForms([{ value: 'fake-own-3', kind: 'text', marker: '[secret removed]' }], 8),
  );

  expect(cut.attachments?.map((bytes) => Buffer.from(bytes).toString())).toStrictEqual([
    'out: [secret removed]\n',
    'nothing',
  ]);
});

test('it keeps the same attachment bytes when no value occurs in them', () => {
  const ctx = setupTest();

  const clean = new Uint8Array(Buffer.from('nothing'));

  const cut = removeGuardedValues(
    { ...ctx.base, attachments: [clean] },
    buildGuardedForms([{ value: 'fake-own-3', kind: 'text', marker: '[secret removed]' }], 8),
  );

  expect(cut.attachments?.[0]).toBe(clean);
});

test('it cuts a vault secret with the marker that names it', () => {
  const ctx = setupTest();

  const marked = buildGuardedForms(
    [{ value: 'vault-pass-word-1', kind: 'text', marker: '[vault password removed: A3]' }],
    8,
  );

  const cut = removeGuardedValues(
    { ...ctx.base, content: { text: 'typed vault-pass-word-1 here' } },
    marked,
  );

  expect(cut.content).toStrictEqual({ text: 'typed [vault password removed: A3] here' });
});

test('it leaves a text that holds a value shorter than the minimum as it is', () => {
  const ctx = setupTest();
  const marked = buildGuardedForms([{ value: 'e', kind: 'text', marker: '[x]' }], 8);
  const settled: Settled = { ...ctx.base, content: { text: 'see the page', 'page-e': 'e' } };

  expect(removeGuardedValues(settled, marked).content).toStrictEqual(settled.content);
});

test('it cuts a card number and a card code that a tool returns as JSON numbers', () => {
  const ctx = setupTest();

  const marked = buildGuardedForms(
    [
      { value: '4929111122223333', kind: 'card_number', marker: '[vault card number removed: B7]' },
      { value: '581', kind: 'card_code', marker: '[vault card code removed: B7]' },
    ],
    64,
  );

  const cut = removeGuardedValues(
    { ...ctx.base, content: { number: 4_929_111_122_223_333, code: 581, count: 3, nested: [581] } },
    marked,
  );

  expect(cut.content).toStrictEqual({
    number: '[vault card number removed: B7]',
    code: '[vault card code removed: B7]',
    count: 3,
    nested: ['[vault card code removed: B7]'],
  });
});

test('it leaves the digits of a card code in a picture that nixie encoded, and cuts every other value', () => {
  const ctx = setupTest();

  const picture = new Uint8Array(Buffer.from('581 4929111122223333 fake-own-4'));

  const cut = removeGuardedValues(
    { ...ctx.base, attachments: [picture], areAttachmentsReencoded: true },
    buildGuardedForms(
      [
        { value: '4929111122223333', kind: 'card_number', marker: '[number removed]' },
        { value: 'fake-own-4', kind: 'text', marker: '[secret removed]' },
        { value: '581', kind: 'card_code', marker: '[code removed]' },
      ],
      8,
    ),
  );

  expect(Buffer.from(cut.attachments?.[0] ?? []).toString()).toBe(
    '581 [number removed] [secret removed]',
  );
});

test('it cuts a card code from the text and the reply beside a picture that nixie encoded', () => {
  const ctx = setupTest();

  const settled: Settled = {
    ...ctx.base,
    content: { text: 'code 581' },
    reply: { kind: 'typed', result: { text: 'code 581' }, images: [] },
    attachments: [],
    areAttachmentsReencoded: true,
  };

  const cut = removeGuardedValues(
    settled,
    buildGuardedForms([{ value: '581', kind: 'card_code', marker: '[code removed]' }], 8),
  );

  expect([cut.content, cut.reply]).toStrictEqual([
    { text: 'code [code removed]' },
    { kind: 'typed', result: { text: 'code [code removed]' }, images: [] },
  ]);
});

test('it cuts a card code from a picture that nixie stores as it came', () => {
  const ctx = setupTest();

  const cut = removeGuardedValues(
    { ...ctx.base, attachments: [new Uint8Array(Buffer.from('GIF89a code 581'))] },
    buildGuardedForms([{ value: '581', kind: 'card_code', marker: '[code removed]' }], 8),
  );

  expect(Buffer.from(cut.attachments?.[0] ?? []).toString()).toBe('GIF89a code [code removed]');
});
