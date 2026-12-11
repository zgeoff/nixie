import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { buildMockInputAddedRecord } from '../test-utils/build-mock-input-added-record';
import { buildMockMessageRecord } from '../test-utils/build-mock-message-record';
import { buildMockRequestEndedRecord } from '../test-utils/build-mock-request-ended-record';
import { buildMockRequestStartedRecord } from '../test-utils/build-mock-request-started-record';
import { buildMockTranscriptOpenedRecord } from '../test-utils/build-mock-transcript-opened-record';
import { buildInput } from './build-input';
import { modelRequestEndedCodec } from './model-request-ended-codec';
import { modelRequestStartedCodec } from './model-request-started-codec';
import { serializeInput } from './serialize-input';

test('it gives equal bytes when it builds the same records twice', () => {
  const records = [
    buildMockTranscriptOpenedRecord({ sequence: 1 }),
    buildMockMessageRecord({
      sequence: 3,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3', depth: 2 } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '3:1', result: 40 },
      messages: [
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'Bed 4: beans.' }],
        },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 5,
      payload: { source: 'tool', callKey: '3:0', result: 41 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'Bed 3: kale.' }],
        },
      ],
    }),
  ];

  expect(serializeInput(buildInput(records))).toBe(serializeInput(buildInput(records)));
});

test("it gives the opening's tools with their deferred flags, and each result with the tools it loads", () => {
  const built = buildInput([
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        {
          name: 'mcp__nixie__beds_dig',
          description: 'Digs one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        {
          name: 'mcp__nixie__tool_search',
          description: 'Finds a tool.',
          inputSchema: { type: 'object' },
        },
      ],
    }),
    buildMockMessageRecord({
      sequence: 3,
      content: [
        { type: 'call', id: 'toolu_01', name: 'mcp__nixie__tool_search', input: { query: 'dig' } },
        {
          type: 'call',
          id: 'toolu_02',
          name: 'mcp__nixie__tool_search',
          input: { query: 'water' },
        },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '3:1', result: 40 },
      messages: [
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_water'],
        },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 5,
      payload: { source: 'tool', callKey: '3:0', result: 41 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_dig, mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_dig', 'mcp__nixie__beds_water'],
        },
      ],
    }),
  ]);

  expect(built).toStrictEqual({
    status: 'ready',
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        {
          name: 'mcp__nixie__beds_dig',
          description: 'Digs one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
        {
          name: 'mcp__nixie__tool_search',
          description: 'Finds a tool.',
          inputSchema: { type: 'object' },
        },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'call',
              id: 'toolu_01',
              name: 'mcp__nixie__tool_search',
              input: { query: 'dig' },
            },
            {
              type: 'call',
              id: 'toolu_02',
              name: 'mcp__nixie__tool_search',
              input: { query: 'water' },
            },
          ],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_dig, mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_dig', 'mcp__nixie__beds_water'],
        },
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_water'],
        },
      ],
    },
    images: [],
  });
});

test('it gives equal bytes for equal records whose deferred flags and loads were written in another key order', () => {
  const message = buildMockMessageRecord({
    sequence: 3,
    content: [
      { type: 'call', id: 'toolu_01', name: 'mcp__nixie__tool_search', input: { query: 'water' } },
    ],
  });

  const first = [
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
      ],
    }),
    message,
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '3:0', result: 40 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_water'],
        },
      ],
    }),
  ];

  const second = [
    buildMockTranscriptOpenedRecord({
      sequence: 1,
      tools: [
        {
          isDeferred: true,
          inputSchema: { type: 'object' },
          description: 'Waters one bed.',
          name: 'mcp__nixie__beds_water',
        },
      ],
    }),
    message,
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '3:0', result: 40 },
      messages: [
        {
          loads: ['mcp__nixie__beds_water'],
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          isError: false,
          call: 0,
          role: 'result',
        },
      ],
    }),
  ];

  expect(serializeInput(buildInput(second))).toBe(serializeInput(buildInput(first)));
});

test('it names the record and place of each image it sends, in the order of the image blocks', () => {
  const built = buildInput([
    buildMockTranscriptOpenedRecord({ sequence: 1 }),
    buildMockMessageRecord({
      sequence: 3,
      content: [
        { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
        { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '3:1', result: 40 },
      messages: [
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [
            { type: 'text', text: 'Bed 4.' },
            {
              type: 'image',
              mediaType: 'image/png',
              sha256: 'b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4',
              bytes: 6,
            },
          ],
        },
      ],
    }),
    buildMockInputAddedRecord({
      sequence: 5,
      payload: { source: 'tool', callKey: '3:0', result: 41 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [
            { type: 'text', text: 'Bed 3.' },
            {
              type: 'image',
              mediaType: 'image/png',
              sha256: 'b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3',
              bytes: 6,
            },
            {
              type: 'image',
              mediaType: 'image/png',
              sha256: 'b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5',
              bytes: 6,
            },
          ],
        },
      ],
    }),
  ]);

  const images = built.status === 'ready' ? built.images : null;

  expect(images).toStrictEqual([
    { record: 5, place: 0 },
    { record: 5, place: 1 },
    { record: 4, place: 0 },
  ]);
});

test('it gives the bytes of sequence order for records read in another order', () => {
  const older = buildMockTranscriptOpenedRecord({ sequence: 1, system: 'The old prompt.' });
  const opening = buildMockTranscriptOpenedRecord({ sequence: 2, system: 'The new prompt.' });

  const question = buildMockInputAddedRecord({
    sequence: 3,
    payload: { source: 'notice' },
    messages: [{ role: 'user', content: [{ type: 'text', text: 'How is bed 3?' }] }],
  });

  const followUp = buildMockInputAddedRecord({
    sequence: 4,
    payload: { source: 'notice' },
    messages: [{ role: 'user', content: [{ type: 'text', text: 'And bed 4?' }] }],
  });

  expect(serializeInput(buildInput([followUp, opening, question, older]))).toBe(
    '{"images":[],"input":{"cacheKey":"00000000-0000-4000-8000-000000000001","messages":[' +
      '{"content":[{"text":"The garden log so far.","type":"text"}],"role":"user"},' +
      '{"content":[{"text":"How is bed 3?","type":"text"}],"role":"user"},' +
      '{"content":[{"text":"And bed 4?","type":"text"}],"role":"user"}],' +
      '"system":"The new prompt.",' +
      '"tools":[{"description":"Reads one bed.","inputSchema":{"type":"object"},"name":"beds.read"}]},' +
      '"status":"ready"}',
  );
});

test('it answers no_opening for a thread with no opening record', () => {
  expect(
    buildInput([
      buildMockInputAddedRecord({ sequence: 2 }),
      buildMockMessageRecord({ sequence: 3 }),
    ]),
  ).toStrictEqual({ status: 'no_opening' });
});

test('it builds the input of a transcript whose interrupted request end holds no erasable field', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      { ...buildMockRequestStartedRecord({ sequence: 2 }), erasable: { status: 'none' } },
      { ...buildMockRequestEndedRecord({ sequence: 3, request: 2 }), erasable: { status: 'none' } },
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] }],
    },
  });
});

test('it ignores every record before the newest opening', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        cacheKey: '11111111-1111-4111-8111-111111111111',
        system: 'The old prompt.',
      }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: { source: 'notice' },
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Before the new opening.' }] }],
      }),
      buildMockTranscriptOpenedRecord({
        sequence: 3,
        cacheKey: '22222222-2222-4222-8222-222222222222',
        system: 'The new prompt.',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Summary: kale is in.' }] }],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'notice' },
        messages: [{ role: 'user', content: [{ type: 'text', text: 'After the new opening.' }] }],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '22222222-2222-4222-8222-222222222222',
      system: 'The new prompt.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Summary: kale is in.' }] },
        { role: 'user', content: [{ type: 'text', text: 'After the new opening.' }] },
      ],
    },
  });
});

test('it answers open_round with the message whose call has no input record', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [
          { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
          { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:0', result: 40 },
        messages: [
          {
            role: 'result',
            call: 0,
            isError: false,
            content: [{ type: 'text', text: 'Bed 3: kale.' }],
          },
        ],
      }),
    ]),
  ).toStrictEqual({ status: 'open_round', message: 3 });
});

test('it answers ready once every call of the message has an input record', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:0', result: 40 },
        messages: [
          {
            role: 'result',
            call: 0,
            isError: false,
            content: [{ type: 'text', text: 'Bed 3: kale.' }],
          },
        ],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'Bed 3: kale.' }],
        },
      ],
    },
  });
});

test('it answers open_round for a call that its message holds and its stored count leaves out', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
        calls: 0,
      }),
    ]),
  ).toStrictEqual({ status: 'open_round', message: 3 });
});

test('it refuses a tool input record that holds no result for its call', () => {
  expect(() =>
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:0', result: 40 },
        messages: [],
      }),
    ]),
  ).toThrow(/messages/u);
});

test('it refuses an images record with no markers', () => {
  expect(() =>
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      {
        ...buildMockInputAddedRecord({ sequence: 2, payload: { source: 'images', from: 2 } }),
        erasable: { status: 'readable', fields: { messages: [] } },
      },
    ]),
  ).toThrow(/markers/u);
});

test('it answers no_marker with the record and the image when the images record has no markers', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({ sequence: 3, payload: { source: 'images', from: 3 } }),
    ]),
  ).toStrictEqual({ status: 'no_marker', record: 1, image: 0 });
});

test('it answers no_marker for the cut image that the images record gives no marker', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [40],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 39 },
        },
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1',
                bytes: 6,
              },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 3,
        payload: { source: 'images', from: 3 },
        markers: [{ record: 2, place: 0, text: '<dropped-image id="bed-3" n="1"/>' }],
      }),
    ]),
  ).toStrictEqual({ status: 'no_marker', record: 2, image: 1 });
});

test('it answers open_round when the result of a call key names another call', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [{ type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } }],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:0', result: 40 },
        messages: [
          {
            role: 'result',
            call: 1,
            isError: false,
            content: [{ type: 'text', text: 'Bed 3: kale.' }],
          },
        ],
      }),
    ]),
  ).toStrictEqual({ status: 'open_round', message: 3 });
});

test('it puts results stored out of call order after their message in call order', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [20],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 0 },
        },
        messages: [{ role: 'user', content: [{ type: 'text', text: 'How are beds 3 and 4?' }] }],
      }),
      buildMockMessageRecord({
        sequence: 3,
        content: [
          { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
          { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:1', result: 40 },
        messages: [
          {
            role: 'result',
            call: 1,
            isError: false,
            content: [{ type: 'text', text: 'Bed 4: beans.' }],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 5,
        payload: { source: 'tool', callKey: '3:0', result: 41 },
        messages: [
          {
            role: 'result',
            call: 0,
            isError: true,
            content: [{ type: 'text', text: 'Bed 3 is locked.' }],
          },
        ],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        { role: 'user', content: [{ type: 'text', text: 'How are beds 3 and 4?' }] },
        {
          role: 'assistant',
          content: [
            { type: 'call', id: 'toolu_01', name: 'beds.read', input: { bed: '3' } },
            { type: 'call', id: 'toolu_02', name: 'beds.read', input: { bed: '4' } },
          ],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: true,
          content: [{ type: 'text', text: 'Bed 3 is locked.' }],
        },
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'Bed 4: beans.' }],
        },
      ],
    },
  });
});

test('it lets no field of a started request and no text of an ended request reach the input', () => {
  const started = buildMockLogRecord({
    sequence: 2,
    kind: 'model.request_started',
    thread: 'conversation',
    payload: modelRequestStartedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      purpose: 'turn',
      stepKey: 'step-started-7QX',
      inputHash: 'efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef',
    }),
  });

  const ended = buildMockLogRecord({
    sequence: 3,
    kind: 'model.request_ended',
    thread: 'conversation',
    payload: modelRequestEndedCodec.encode({
      model: 'claude-test-1',
      profile: 'chat-direct',
      request: 2,
      outcome: 'failed',
      error: 'guest',
      usage: {
        uncachedInputTokens: 0,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    }),
    erasable: { status: 'readable', fields: { detail: 'Ended-detail-4MV' } },
  });

  expect(
    buildInput([buildMockTranscriptOpenedRecord({ sequence: 1 }), started, ended]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] }],
    },
  });
});

test('it gives each cut image its own marker when results were stored out of call order', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockMessageRecord({
        sequence: 3,
        content: [
          { type: 'call', id: 'toolu_01', name: 'beds.photo', input: { bed: '3' } },
          { type: 'call', id: 'toolu_02', name: 'beds.photo', input: { bed: '4' } },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'tool', callKey: '3:1', result: 40 },
        messages: [
          {
            role: 'result',
            call: 1,
            isError: false,
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 5,
        payload: { source: 'tool', callKey: '3:0', result: 41 },
        messages: [
          {
            role: 'result',
            call: 0,
            isError: false,
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 6,
        payload: { source: 'images', from: 6 },
        messages: [],
        markers: [
          { record: 4, place: 0, text: '<dropped-image id="bed-4" n="1"/>' },
          { record: 5, place: 0, text: '<dropped-image id="bed-3" n="1"/>' },
        ],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'assistant',
          content: [
            { type: 'call', id: 'toolu_01', name: 'beds.photo', input: { bed: '3' } },
            { type: 'call', id: 'toolu_02', name: 'beds.photo', input: { bed: '4' } },
          ],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: '<dropped-image id="bed-3" n="1"/>' }],
        },
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: '<dropped-image id="bed-4" n="1"/>' }],
        },
      ],
    },
  });
});

test('it takes the markers of the newer images record and keeps an image at or after its first record', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({
        sequence: 1,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: { source: 'images', from: 2 },
        messages: [],
        markers: [{ record: 1, place: 0, text: '<dropped-image id="older-mark" n="1"/>' }],
      }),
      buildMockInputAddedRecord({
        sequence: 3,
        payload: { source: 'notice' },
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                mediaType: 'image/jpeg',
                sha256: 'a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 4,
        payload: { source: 'images', from: 3 },
        messages: [],
        markers: [{ record: 1, place: 0, text: '<dropped-image id="newer-mark" n="1"/>' }],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [{ record: 3, place: 0 }],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: '<dropped-image id="newer-mark" n="1"/>' }],
        },
        {
          role: 'user',
          content: [
            {
              type: 'image',
              mediaType: 'image/jpeg',
              sha256: 'a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3',
              bytes: 6,
            },
          ],
        },
      ],
    },
  });
});

test('it keeps 2 equal images in one record as 2 images, each with its own marker', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: { source: 'notice' },
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7',
                bytes: 6,
              },
              { type: 'text', text: 'The same photo twice.' },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 3,
        payload: { source: 'images', from: 3 },
        messages: [],
        markers: [
          { record: 2, place: 1, text: '<dropped-image id="second" n="1"/>' },
          { record: 2, place: 0, text: '<dropped-image id="first" n="1"/>' },
        ],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: '<dropped-image id="first" n="1"/>' },
            { type: 'text', text: 'The same photo twice.' },
            { type: 'text', text: '<dropped-image id="second" n="1"/>' },
          ],
        },
      ],
    },
  });
});

test('it gives a cut image no second marker when its record names that marker as shown', () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [40],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 39 },
        },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'The plan for bed 3.' },
              { type: 'text', text: '<dropped-image id="plan" n="1"/>' },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1',
                bytes: 6,
              },
            ],
          },
        ],
        markers: [{ place: 0, text: '<dropped-image id="plan" n="1"/>' }],
      }),
      buildMockInputAddedRecord({
        sequence: 3,
        payload: { source: 'images', from: 3 },
        messages: [],
        markers: [{ record: 2, place: 0, text: '<dropped-image id="plan" n="1"/>' }],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'The plan for bed 3.' },
            { type: 'text', text: '<dropped-image id="plan" n="1"/>' },
          ],
        },
      ],
    },
  });
});

test("it gives a cut image its marker when only a result's text holds that marker", () => {
  expect(
    buildInput([
      buildMockTranscriptOpenedRecord({ sequence: 1 }),
      buildMockInputAddedRecord({
        sequence: 2,
        payload: {
          source: 'inbox',
          read: [40],
          marks: { pinnedCore: [], retrieved: [], invalidatedThrough: 39 },
        },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Bed 3 photo <tool-image id="a1b2c3d4e5f6"/>' },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1',
                bytes: 6,
              },
            ],
          },
        ],
      }),
      buildMockInputAddedRecord({
        sequence: 3,
        payload: { source: 'images', from: 3 },
        messages: [],
        markers: [{ record: 2, place: 0, text: '<tool-image id="a1b2c3d4e5f6"/>' }],
      }),
    ]),
  ).toStrictEqual({
    status: 'ready',
    images: [],
    input: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Bed 3 photo <tool-image id="a1b2c3d4e5f6"/>' },
            { type: 'text', text: '<tool-image id="a1b2c3d4e5f6"/>' },
          ],
        },
      ],
    },
  });
});
