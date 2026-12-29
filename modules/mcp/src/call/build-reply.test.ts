import { expect, test } from 'bun:test';
import type { JsonValue } from '@heynixie/kernel';
import { toOutputSchema } from '../tools/to-output-schema.ts';
import { buildReply } from './build-reply.ts';

function setupTest() {
  return {
    // A tool that lists no output form, and one that does.
    plain: { data: null, textChars: 1000 },
    counting: {
      data: toOutputSchema({
        type: 'object',
        properties: { count: { type: 'integer' } },
        required: ['count'],
      }),
      textChars: 10,
    },
    picture: Uint8Array.fromHex('89504e470d0a1a0a'),
  };
}

test('it joins the texts with a blank line between them', () => {
  const ctx = setupTest();

  const reply = buildReply(
    {
      content: [
        { type: 'text', text: 'one' },
        { type: 'text', text: 'two' },
      ],
    },
    ctx.plain,
  );

  expect(reply).toStrictEqual({
    kind: 'done',
    text: 'one\n\ntwo',
    pictures: [],
    leftOut: 0,
    isBlank: false,
  });
});

test('it gives each picture by the type of its bytes, and counts every other part', () => {
  const ctx = setupTest();

  const reply = buildReply(
    {
      content: [
        { type: 'text', text: 'one' },
        { type: 'image', data: ctx.picture.toBase64(), mimeType: 'image/jpeg' },
        { type: 'image', data: 'AQID', mimeType: 'image/png' },
        { type: 'image', data: 'not base64!', mimeType: 'image/png' },
        { type: 'audio', data: 'x', mimeType: 'audio/wav' },
      ],
    },
    ctx.plain,
  );

  expect(reply).toStrictEqual({
    kind: 'done',
    text: 'one',
    pictures: [{ mediaType: 'image/png', bytes: ctx.picture }],
    leftOut: 3,
    isBlank: false,
  });
});

test('it counts a part in a form of its own, and reads the rest', () => {
  const ctx = setupTest();

  const reply = buildReply(
    { content: [{ type: 'text', text: 'one' }, { type: 'chart', data: { rows: 3 } }, 'loose'] },
    ctx.plain,
  );

  expect(reply).toMatchObject({ kind: 'done', text: 'one', leftOut: 2 });
});

test('it counts each part beside the data that is neither words nor a picture', () => {
  const ctx = setupTest();

  const reply = buildReply(
    {
      content: [
        { type: 'text', text: 'three' },
        { type: 'audio', data: 'x' },
      ],
      structuredContent: { count: 3 },
    },
    ctx.counting,
  );

  expect(reply).toMatchObject({ kind: 'done', data: { count: 3 }, leftOut: 1 });
});

test('it gives every picture of an answer that holds many', () => {
  const ctx = setupTest();
  const image = { type: 'image', data: ctx.picture.toBase64() };
  const reply = buildReply({ content: Array.from({ length: 25 }, () => image) }, ctx.plain);

  expect(reply).toMatchObject({ pictures: { length: 25 }, leftOut: 0, isBlank: true });
});

test('it counts only the words of the server against the limit', () => {
  const reply = buildReply(
    { content: [{ type: 'text', text: 'abcd' }, { type: 'resource' }] },
    { data: null, textChars: 4 },
  );

  expect(reply).toMatchObject({ kind: 'done', text: 'abcd', leftOut: 1 });
});

test.each([
  ['the texts beside data', [{ type: 'text', text: 'one' }], 'one'],
  ['data alone as JSON', [], '{"count":3}'],
])('it gives %s for a tool that lists no output form', (_name, content, text) => {
  const ctx = setupTest();
  const reply = buildReply({ content, structuredContent: { count: 3 } }, ctx.plain);

  expect(reply).toStrictEqual({ kind: 'done', text, pictures: [], leftOut: 0, isBlank: false });
});

test.each<[string, readonly { type: string; text: string }[], JsonValue]>([
  ['no part', [], null],
  ['only blanks', [{ type: 'text', text: ' \n' }], { rows: [1] }],
  ['data whose every value is empty', [], { rows: [], note: '', next: null }],
  ['an empty list', [], []],
])('it calls an answer with %s blank', (_name, content, structuredContent) => {
  const ctx = setupTest();
  const reply = buildReply({ content, structuredContent }, ctx.plain);

  expect(reply).toMatchObject({ kind: 'done', isBlank: true });
});

test('it gives the whole data of a tool that lists an output form, and no text', () => {
  const ctx = setupTest();
  const structuredContent = { count: 3, note: 'x'.repeat(50) };

  const reply = buildReply(
    { content: [{ type: 'text', text: 'three' }], structuredContent },
    ctx.counting,
  );

  expect(reply).toStrictEqual({
    kind: 'done',
    text: '',
    data: structuredContent,
    pictures: [],
    leftOut: 0,
    isBlank: false,
  });
});

test.each([
  ['text alone', { content: [{ type: 'text', text: 'three' }] }, 'three'],
  [
    'text with data that breaks the form',
    { content: [{ type: 'text', text: 'three' }], structuredContent: { count: 'three' } },
    'three',
  ],
  ['data that breaks the form', { structuredContent: { count: '3' } }, '{"count":"3"}'],
  [
    'data that breaks the form beside whitespace',
    { content: [{ type: 'text', text: ' \n' }], structuredContent: { count: '3' } },
    '{"count":"3"}',
  ],
])('it gives %s as text from a tool that lists an output form', (_name, answer, text) => {
  const ctx = setupTest();
  const reply = buildReply(answer, { ...ctx.counting, textChars: 100 });

  expect(reply).toStrictEqual({ kind: 'done', text, pictures: [], leftOut: 0, isBlank: false });
});

test.each([
  ['an empty answer', { content: [] }, 'answered with nothing'],
  ['whitespace alone', { content: [{ type: 'text', text: ' \n' }] }, 'answered with nothing'],
  [
    'an unreadable part alone',
    { content: [{ type: 'audio', data: 'x' }] },
    "answered in a form that nixie can't read",
  ],
])('it calls %s broken from a tool that lists an output form', (_name, result, fault) => {
  const ctx = setupTest();

  expect(buildReply(result, ctx.counting)).toStrictEqual({ kind: 'broken', fault });
});

test('it calls an answer broken that is no result at all', () => {
  const ctx = setupTest();

  expect(buildReply('nope', ctx.plain).kind).toBe('broken');
});

test('it gives an error of the tool in the words of the server, cut, whatever form the tool lists', () => {
  const ctx = setupTest();
  const answer = { content: [{ type: 'text', text: 'e'.repeat(30) }], isError: true };

  expect(buildReply(answer, ctx.counting)).toStrictEqual({
    kind: 'refused',
    reason: `The server answered: ${'e'.repeat(10)}\n[the server sent 30 characters, and these are the first 10]`,
  });
});

test('it refuses a question for the user', () => {
  const ctx = setupTest();

  expect(buildReply({ resultType: 'input_required' }, ctx.plain).kind).toBe('refused');
});
