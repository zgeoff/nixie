import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderActionResult } from './render-action-result';

test("it fences the result's text in an element that names its source", () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'untrusted',
    erasable: { status: 'readable', fields: { result: { answer: 'Ten.' } } },
  });

  const block = renderActionResult(record, null, () => 'fence1');

  expect(block).toStrictEqual({
    text: [
      '<tool-result source="untrusted" fence="fence1">',
      '{"answer":"Ten."}',
      '</tool-result fence="fence1">',
    ].join('\n'),
    images: [],
  });
});

test('it shows the message of an error result as it is', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'untrusted',
    erasable: { status: 'readable', fields: { message: 'the export is not here' } },
  });

  const block = renderActionResult(record, null, () => 'fence1');

  expect(block.text).toContain('\nthe export is not here\n');
});

test('it never shows what the tool recorded for the server alone', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'owner_data',
    erasable: {
      status: 'readable',
      fields: { result: { ok: true }, hidden: { token: 'secret-value' } },
    },
  });

  const block = renderActionResult(record, null, () => 'fence1');

  expect(block.text).not.toContain('secret-value');
});

test('it says a forgotten result is gone', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    erasable: { status: 'shredded' },
  });

  const block = renderActionResult(record, null, () => 'fence1');

  expect(block.text).toContain('[a result since forgotten]');
});

test('it puts a marker for each image in the text and sends the image with its marker', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    erasable: { status: 'readable', fields: { result: { ok: true } } },
  });

  const bytes = new Uint8Array([1, 2, 3]);

  const block = renderActionResult(
    record,
    { result: { ok: true }, images: [{ mediaType: 'image/png', bytes }] },
    () => 'id1',
  );

  expect(block.images).toStrictEqual([
    { marker: '<tool-image id="id1"/>', mediaType: 'image/png', data: bytes.toBase64() },
  ]);

  expect(block.text).toContain('<tool-image id="id1"/>');
});

test('it shows what the call returned when the record keeps less, such as the IDs of the entries it read', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'untrusted',
    erasable: { status: 'readable', fields: { result: { entries: ['e1'] } } },
  });

  const block = renderActionResult(
    record,
    { result: { entries: [{ id: 'e1', text: 'The ferry leaves at nine.' }] }, images: [] },
    () => 'fence1',
  );

  expect(block.text).toBe(
    [
      '<tool-result source="untrusted" fence="fence1">',
      '{"entries":[{"id":"e1","text":"The ferry leaves at nine."}]}',
      '</tool-result fence="fence1">',
    ].join('\n'),
  );
});

test('it shows neither the reply nor its images once a forget shredded the result', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    erasable: { status: 'shredded' },
  });

  const block = renderActionResult(
    record,
    {
      result: { text: 'The ferry leaves at nine.' },
      images: [{ mediaType: 'image/png', bytes: new Uint8Array([1, 2, 3]) }],
    },
    () => 'fence1',
  );

  expect(block).toStrictEqual({
    text: [
      '<tool-result source="untrusted" fence="fence1">',
      '[a result since forgotten]',
      '</tool-result fence="fence1">',
    ].join('\n'),
    images: [],
  });
});

test("it cuts the tool's own text past the cap before the fence, and says how much it cut", () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'untrusted',
    erasable: { status: 'readable', fields: {} },
  });

  const block = renderActionResult(
    record,
    { result: { text: 'a'.repeat(200_004) }, images: [] },
    () => 'fence1',
    200_000,
  );

  const lines = block.text.split('\n');

  expect({
    first: lines.at(0),
    closing: lines.at(-2),
    note: lines.at(-1),
    length: block.text.length < 200_300,
  }).toStrictEqual({
    first: '<tool-result source="untrusted" fence="fence1">',
    closing: '</tool-result fence="fence1">',
    note: '[nixie cut the rest of this result: about 4 tokens left out, and they are not available.]',
    length: true,
  });
});

test('it names the record in the note when the model read the cut text from it', () => {
  const record = buildMockLogRecord({
    sequence: 41,
    kind: 'tool_result',
    thread: 'conversation',
    contentSource: 'untrusted',
    erasable: { status: 'readable', fields: { message: 'b'.repeat(40) } },
  });

  const block = renderActionResult(record, null, () => 'fence1', 20);

  expect(block.text.split('\n').at(-1)).toBe(
    '[nixie cut the rest of this result: about 5 tokens left out. Event #41 in the event log holds the whole result.]',
  );
});
