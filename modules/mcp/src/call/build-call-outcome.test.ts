import { expect, test } from 'bun:test';
import { resultCeilingChars } from '@heynixie/tools/definition';
import { buildToolForm } from '../test-utils/build-tool-form';
import { buildCallOutcome } from './build-call-outcome';

test('it joins the text blocks by a blank line when the pinned form has no output schema', () => {
  const answer = {
    content: [
      { type: 'text', text: 'one' },
      { type: 'text', text: 'two' },
    ],
  };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 100_000),
  ).toStrictEqual({
    status: 'ok',
    result: { text: 'one\n\ntwo' },
  });
});

test('it returns image blocks as images and counts every other block in a last line', () => {
  const answer = {
    content: [
      { type: 'text', text: 'one' },
      { type: 'image', data: 'AQID', mimeType: 'image/png' },
      { type: 'audio', data: 'x', mimeType: 'audio/wav' },
      { type: 'resource_link', uri: 'https://example.org' },
    ],
  };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 100_000),
  ).toStrictEqual({
    status: 'ok',
    result: { text: 'one\n\n[2 other blocks were dropped]' },
    images: [{ mediaType: 'image/png', bytes: Buffer.from([1, 2, 3]) }],
  });
});

test('it ignores structured content when the pinned form has no output schema', () => {
  const answer = { content: [{ type: 'text', text: 'one' }], structuredContent: { id: 'x' } };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 100_000),
  ).toStrictEqual({
    status: 'ok',
    result: { text: 'one' },
  });
});

test('it returns the structured content of a tool whose pinned form has an output schema', () => {
  const form = buildToolForm({
    name: 'item_get',
    outputSchema: { type: 'object', properties: { id: { type: 'string' } } },
  });

  const answer = { content: [{ type: 'text', text: '{}' }], structuredContent: { id: 'x' } };

  expect(buildCallOutcome('tracker.item_get', form, answer, 100_000)).toStrictEqual({
    status: 'ok',
    result: { id: 'x' },
  });
});

test('it returns an error when a tool with an output schema answers with no structured content', () => {
  const form = buildToolForm({
    name: 'item_get',
    outputSchema: { type: 'object', properties: {} },
  });

  expect(
    buildCallOutcome('tracker.item_get', form, { content: [{ type: 'text', text: 'x' }] }, 100_000),
  ).toStrictEqual({
    status: 'error',
    message: 'tracker.item_get answered with no structured content',
  });
});

test('it keeps the text of a server error, whatever the output schema says', () => {
  const form = buildToolForm({
    name: 'item_get',
    outputSchema: { type: 'object', properties: {} },
  });

  const answer = { content: [{ type: 'text', text: 'no such item' }], isError: true };

  expect(buildCallOutcome('tracker.item_get', form, answer, 100_000)).toStrictEqual({
    status: 'ok',
    result: { text: 'no such item' },
    isError: true,
  });
});

test('it returns an error for an answer that is no result', () => {
  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), 'nope', 100_000),
  ).toStrictEqual({
    status: 'error',
    message: 'tracker.item_get answered in a form that nixie cannot read',
  });
});

test('it returns an error when structured content breaks the output schema', () => {
  const form = buildToolForm({
    name: 'item_get',
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'integer' } },
      required: ['count'],
    },
  });

  const answer = { content: [], structuredContent: { count: 'three' } };

  expect(buildCallOutcome('tracker.item_get', form, answer, 100_000)).toStrictEqual({
    status: 'error',
    message: 'tracker.item_get answered outside its output schema',
  });
});

test('it keeps the head of a text past the limit and ends with its length', () => {
  const answer = { content: [{ type: 'text', text: `${'a'.repeat(1000)}${'b'.repeat(1000)}` }] };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 1000),
  ).toStrictEqual({
    status: 'ok',
    result: {
      text: `${'a'.repeat(1000)}\n[the server returned 2,000 characters; the first 1,000 are shown]`,
    },
  });
});

test('it keeps a text at the limit as it is', () => {
  const answer = { content: [{ type: 'text', text: 'a'.repeat(1000) }] };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 1000),
  ).toStrictEqual({ status: 'ok', result: { text: 'a'.repeat(1000) } });
});

test('it cuts the text of a server error the same way', () => {
  const answer = { content: [{ type: 'text', text: 'e'.repeat(30) }], isError: true };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 10),
  ).toStrictEqual({
    status: 'ok',
    result: {
      text: `${'e'.repeat(10)}\n[the server returned 30 characters; the first 10 are shown]`,
    },
    isError: true,
  });
});

test('it never cuts structured content', () => {
  const form = buildToolForm({
    name: 'item_get',
    outputSchema: { type: 'object', properties: { body: { type: 'string' } } },
  });

  const answer = { content: [], structuredContent: { body: 'x'.repeat(50) } };

  expect(buildCallOutcome('tracker.item_get', form, answer, 10)).toStrictEqual({
    status: 'ok',
    result: { body: 'x'.repeat(50) },
  });
});

test('it cuts a text whose JSON passes the ceiling before the limit, so settlement keeps its preview', () => {
  const answer = { content: [{ type: 'text', text: '\\'.repeat(120_000) }] };

  const outcome = buildCallOutcome(
    'tracker.item_get',
    buildToolForm({ name: 'item_get' }),
    answer,
    100_000,
  );

  expect(outcome).toMatchObject({ status: 'ok' });

  const result = outcome.status === 'ok' ? outcome.result : null;

  expect(JSON.stringify(result).length).toBeLessThanOrEqual(resultCeilingChars);
});

test('it counts only the characters of the server, never its own notice of dropped blocks', () => {
  const answer = {
    content: [
      { type: 'text', text: 'abc' },
      { type: 'resource', resource: {} },
    ],
  };

  expect(
    buildCallOutcome('tracker.item_get', buildToolForm({ name: 'item_get' }), answer, 2),
  ).toStrictEqual({
    status: 'ok',
    result: {
      text: 'ab\n[the server returned 3 characters; the first 2 are shown]\n\n[1 other blocks were dropped]',
    },
  });
});
