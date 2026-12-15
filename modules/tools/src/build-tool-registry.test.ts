import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildToolRegistry } from './build-tool-registry';
import { wholeNumber } from './fields/whole-number';
import { buildMockJsonToolDefinition } from './test-utils/build-mock-json-tool-definition';
import { buildMockToolDefinition } from './test-utils/build-mock-tool-definition';
import { testToolTextValues } from './test-utils/test-tool-text-values';

test('it finds a registered tool by name', () => {
  const definition = buildMockJsonToolDefinition({ name: 'notes_read' });

  expect(
    buildToolRegistry([definition], testToolTextValues).findTool('notes_read')?.definition,
  ).toBe(definition);
});

test('it finds nothing for a name it does not hold', () => {
  expect(
    buildToolRegistry([buildMockJsonToolDefinition()], testToolTextValues).findTool('shell'),
  ).toBeNull();
});

test('it refuses two tools with one name', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({ name: 'notes_read' }),
        buildMockJsonToolDefinition({ name: 'notes_read' }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read is defined twice');
});

test('it refuses a send tool that runs direct', () => {
  expect(() =>
    buildToolRegistry(
      [buildMockJsonToolDefinition({ name: 'gmail_send', declaration: { effects: ['send'] } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool gmail_send runs direct, but its effects make it queued');
});

test('it keeps a pinned write queued even when a built-in has the same name', () => {
  const definition = buildMockJsonToolDefinition({
    name: 'widget.publish',
    execution: 'queued',
    pinHash: 'pin-1',
    declaration: { effects: ['write'] },
  });

  const registry = buildToolRegistry([definition], testToolTextValues);

  expect(registry.findTool('widget.publish')?.definition.execution).toBe('queued');
});

test('it refuses a read tool that runs queued', () => {
  expect(() =>
    buildToolRegistry(
      [buildMockJsonToolDefinition({ name: 'notes_read', execution: 'queued' })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read runs queued, but its effects make it direct');
});

test('it refuses a result field with no source of content', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          output: {
            type: 'object',
            properties: { text: { type: 'string' }, author: { type: 'string' } },
          },
        }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, /unsourced \[author\], unknown \[\]/u);
});

test('it refuses a source of content for a field the result does not have', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          declaration: { results: { text: 'owner_data', author: 'untrusted' } },
        }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, /unsourced \[\], unknown \[author\]/u);
});

test('it refuses an input schema that is not an object', () => {
  expect(() =>
    buildToolRegistry(
      [buildMockJsonToolDefinition({ name: 'notes_read', input: { type: 'string' } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read needs an object input schema');
});

test('it reports the path of an input that breaks the input schema', () => {
  const registered = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  ).findTool('notes_read');

  expect(registered?.parseInput({ query: 7 })).toStrictEqual({
    isValid: false,
    errors: 'data/query must be string',
  });
});

test('it reads an input schema only when a call first parses against it', () => {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'notes_read',
        input: { properties: { query: { $ref: '#/$defs/missing' } } },
      }),
    ],
    testToolTextValues,
  );

  expect(() => registry.findTool('notes_read')?.parseInput({ query: 'milk' })).toThrow(
    'Unresolved $ref',
  );
});

test('it accepts an input that meets the input schema', () => {
  const registered = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  ).findTool('notes_read');

  expect(registered?.parseInput({ query: 'milk' })).toStrictEqual({ isValid: true });
});

test('it takes a queued tool with reading effects when its prepare step can add a sending one', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'pages_click',
          execution: 'queued',
          declaration: { effects: ['fetch'] },
          prepare: () => Promise.resolve({ destinations: [], effects: ['send'] }),
        }),
      ],
      testToolTextValues,
    ),
  ).not.toThrow();
});

test('it refuses a variant whose effects make the tool run another way', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'jobs_start',
          variants: {
            pick: () => 'send',
            declarations: {
              send: {
                effects: ['send'],
                destinations: [],
                amount: null,
                content: [],
                results: { text: 'owner_data' },
              },
            },
          },
        }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(
    Error,
    'the tool jobs_start/send runs direct, but its effects make it queued',
  );
});

test('it refuses a variant whose result sources miss a field of the result', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'jobs_start',
          variants: {
            pick: () => 'plain',
            declarations: {
              plain: {
                effects: ['read'],
                destinations: [],
                amount: null,
                content: [],
                results: {},
              },
            },
          },
        }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(
    Error,
    'the tool jobs_start/plain needs an object result whose every field has a source: unsourced [text], unknown []',
  );
});

test('it accepts a paid read tool that runs direct', () => {
  const definition = buildMockJsonToolDefinition({
    name: 'web_search',
    paid: { priceMicros: 25_000 },
  });

  expect(
    buildToolRegistry([definition], testToolTextValues).findTool('web_search')?.definition,
  ).toBe(definition);
});

test.each([0, -5, 0.5])('it refuses a paid tool with the price %d', (priceMicros) => {
  expect(() =>
    buildToolRegistry(
      [buildMockJsonToolDefinition({ name: 'web_search', paid: { priceMicros } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the paid tool web_search needs a price in whole micros above zero');
});

test('it refuses a paid tool that runs queued', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockJsonToolDefinition({
          name: 'shop_order',
          execution: 'queued',
          paid: { priceMicros: 25_000 },
          declaration: { effects: ['send'] },
        }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(
    Error,
    'the paid tool shop_order runs direct, and a queued tool is not paid',
  );
});

test('it serves a tool of a source, and reads the source names again at each read', () => {
  const names = ['tracker.item_get'];

  const served = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'tracker.item_get' })],
    testToolTextValues,
  );

  const registry = buildToolRegistry(
    [buildMockJsonToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
    [
      {
        toolNames: () => names,
        findTool: (name) => served.findTool(name),
      },
    ],
  );

  const before = registry.toolNames;

  names.push('tracker.item_list');

  expect([
    before,
    registry.toolNames,
    registry.findTool('tracker.item_get')?.definition.name,
  ]).toStrictEqual([
    ['notes_read', 'tracker.item_get'],
    ['notes_read', 'tracker.item_get', 'tracker.item_list'],
    'tracker.item_get',
  ]);
});

test('it keeps its own tool when a source holds the same name', () => {
  const own = buildMockJsonToolDefinition({ name: 'notes_read' });

  const registry = buildToolRegistry([own], testToolTextValues, [
    { toolNames: () => ['notes_read'], findTool: () => null },
  ]);

  expect([registry.toolNames, registry.findTool('notes_read')?.definition]).toStrictEqual([
    ['notes_read'],
    own,
  ]);
});

test('it derives the JSON Schema of a tool from its Zod schemas and fills the owner into the text', () => {
  const query = z.string().describe("{{ owner.name }}'s search words");
  const limit = wholeNumber().min(1).exactOptional();
  const input = z.strictObject({ query, limit });
  const tool = buildMockToolDefinition({ name: 'notes_read', input });

  const definition = buildToolRegistry([tool], testToolTextValues).findTool(
    'notes_read',
  )?.definition;

  expect([definition?.input, definition?.output]).toStrictEqual([
    {
      type: 'object',
      properties: {
        query: { type: 'string', description: "your human's search words" },
        limit: { type: 'integer', minimum: 1 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
  ]);
});

test('it checks a call and a result of a Zod tool with its Zod schemas', () => {
  const tool = buildMockToolDefinition({ name: 'notes_read' });
  const registered = buildToolRegistry([tool], testToolTextValues).findTool('notes_read');
  const badQuery = registered?.parseInput({ query: 7 });
  const goodQuery = registered?.parseInput({ query: 'milk' });
  const goodText = registered?.parseOutput({ text: 'a note' });
  const noText = registered?.parseOutput({});

  expect([badQuery, goodQuery, goodText, noText]).toStrictEqual([
    { isValid: false, errors: 'data/query must be string' },
    { isValid: true },
    { isValid: true },
    { isValid: false, errors: "data must have required property 'text'" },
  ]);
});

test('it refuses a Zod tool whose input is not an object', () => {
  const tool = buildMockToolDefinition({ name: 'notes_read', input: z.string() });

  expect(() => buildToolRegistry([tool], testToolTextValues)).toThrowWithMessage(
    Error,
    'the tool notes_read needs an object input schema',
  );
});
