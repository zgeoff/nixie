import { expect, test } from 'bun:test';
import { buildToolRegistry } from './build-tool-registry';
import { buildMockToolDefinition } from './test-utils/build-mock-tool-definition';
import { testToolTextValues } from './test-utils/test-tool-text-values';

test('it finds a registered tool by name', () => {
  const definition = buildMockToolDefinition({ name: 'notes_read' });

  expect(
    buildToolRegistry([definition], testToolTextValues).findTool('notes_read')?.definition,
  ).toBe(definition);
});

test('it finds nothing for a name it does not hold', () => {
  expect(
    buildToolRegistry([buildMockToolDefinition()], testToolTextValues).findTool('shell'),
  ).toBeNull();
});

test('it refuses two tools with one name', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockToolDefinition({ name: 'notes_read' }),
        buildMockToolDefinition({ name: 'notes_read' }),
      ],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read is defined twice');
});

test('it refuses a send tool that runs direct', () => {
  expect(() =>
    buildToolRegistry(
      [buildMockToolDefinition({ name: 'gmail_send', declaration: { effects: ['send'] } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool gmail_send runs direct, but its effects make it queued');
});

test('it refuses a read tool that runs queued', () => {
  expect(() =>
    buildToolRegistry(
      [buildMockToolDefinition({ name: 'notes_read', execution: 'queued' })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read runs queued, but its effects make it direct');
});

test('it refuses a result field with no source of content', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockToolDefinition({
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
        buildMockToolDefinition({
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
      [buildMockToolDefinition({ name: 'notes_read', input: { type: 'string' } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the tool notes_read needs an object input schema');
});

test('it reports the path of an input that breaks the input schema', () => {
  const registered = buildToolRegistry(
    [buildMockToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  ).findTool('notes_read');

  expect(registered?.parseInput({ query: 7 })).toStrictEqual({
    isValid: false,
    errors: 'data/query must be string',
  });
});

test('it compiles an input schema only when a call first parses against it', () => {
  const registry = buildToolRegistry(
    [
      buildMockToolDefinition({
        name: 'notes_read',
        input: { properties: { query: { type: 'sentence' } } },
      }),
    ],
    testToolTextValues,
  );

  expect(() => registry.findTool('notes_read')?.parseInput({ query: 'milk' })).toThrow(
    'type must be JSONType or JSONType[]: sentence',
  );
});

test('it accepts an input that meets the input schema', () => {
  const registered = buildToolRegistry(
    [buildMockToolDefinition({ name: 'notes_read' })],
    testToolTextValues,
  ).findTool('notes_read');

  expect(registered?.parseInput({ query: 'milk' })).toStrictEqual({ isValid: true });
});

test('it takes a queued tool with reading effects when its prepare step can add a sending one', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockToolDefinition({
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
        buildMockToolDefinition({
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
        buildMockToolDefinition({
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
  const definition = buildMockToolDefinition({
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
      [buildMockToolDefinition({ name: 'web_search', paid: { priceMicros } })],
      testToolTextValues,
    ),
  ).toThrowWithMessage(Error, 'the paid tool web_search needs a price in whole micros above zero');
});

test('it refuses a paid tool that runs queued', () => {
  expect(() =>
    buildToolRegistry(
      [
        buildMockToolDefinition({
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
    [buildMockToolDefinition({ name: 'tracker.item_get' })],
    testToolTextValues,
  );

  const registry = buildToolRegistry(
    [buildMockToolDefinition({ name: 'notes_read' })],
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
  const own = buildMockToolDefinition({ name: 'notes_read' });

  const registry = buildToolRegistry([own], testToolTextValues, [
    { toolNames: () => ['notes_read'], findTool: () => null },
  ]);

  expect([registry.toolNames, registry.findTool('notes_read')?.definition]).toStrictEqual([
    ['notes_read'],
    own,
  ]);
});
