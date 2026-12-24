import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildReply } from './build-reply.ts';

function setupTest() {
  return {
    // A tool that lists no output form, and one that does.
    plain: { data: null, textChars: 1000 },
    counting: { data: z.object({ count: z.int() }), textChars: 10 },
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

  expect(reply).toStrictEqual({ kind: 'done', text: 'one\n\ntwo', pictures: [], leftOut: 0 });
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
  });
});

test('it counts only the words of the server against the limit', () => {
  const reply = buildReply(
    { content: [{ type: 'text', text: 'abcd' }, { type: 'resource' }] },
    { data: null, textChars: 4 },
  );

  expect(reply).toStrictEqual({ kind: 'done', text: 'abcd', pictures: [], leftOut: 1 });
});

test.each([
  ['the texts beside data', [{ type: 'text', text: 'one' }], 'one'],
  ['data alone as JSON', [], '{"count":3}'],
])('it gives %s for a tool that lists no output form', (_name, content, text) => {
  const ctx = setupTest();
  const reply = buildReply({ content, structuredContent: { count: 3 } }, ctx.plain);

  expect(reply).toStrictEqual({ kind: 'done', text, pictures: [], leftOut: 0 });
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
  });
});

test.each([
  ['no data', {}],
  ['data that breaks the form', { structuredContent: { count: 'three' } }],
])('it refuses %s from a tool that lists an output form', (_name, answer) => {
  const ctx = setupTest();

  expect(
    buildReply({ content: [{ type: 'text', text: 'x' }], ...answer }, ctx.counting),
  ).toStrictEqual({
    kind: 'refused',
    reason: "the server's data doesn't fit the form that it lists",
  });
});

test('it gives an error of the tool in the words of the server, cut, whatever form the tool lists', () => {
  const ctx = setupTest();
  const answer = { content: [{ type: 'text', text: 'e'.repeat(30) }], isError: true };

  expect(buildReply(answer, ctx.counting)).toStrictEqual({
    kind: 'refused',
    reason: `The server answered: ${'e'.repeat(10)}\n[the server sent 30 characters, and these are the first 10]`,
  });
});

test.each([
  ['no result at all', 'nope'],
  ['a question for the user', { resultType: 'input_required' }],
])('it refuses %s', (_name, answer) => {
  const ctx = setupTest();

  expect(buildReply(answer, ctx.plain).kind).toBe('refused');
});
