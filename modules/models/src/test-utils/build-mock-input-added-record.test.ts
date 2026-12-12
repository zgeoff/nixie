import { expect, test } from 'bun:test';
import { buildMockInputAddedRecord } from './build-mock-input-added-record';

test('it builds a readable notice input, and lets a test override its sequence', () => {
  expect(buildMockInputAddedRecord({ sequence: 9 })).toStrictEqual({
    sequence: 9,
    recordedAt: expect.any(Date),
    kind: 'model.input_added',
    thread: 'conversation',
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    definitions: { snapshotHash: expect.any(String) },
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: 'notice',
    },
    erasable: {
      status: 'readable',
      fields: {
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Older images were left out.' }] },
        ],
      },
    },
  });
});

test('it builds an images input with no messages and no markers when a test overrides only its source', () => {
  expect(
    buildMockInputAddedRecord({ sequence: 9, payload: { source: 'images', from: 4 } }),
  ).toStrictEqual({
    sequence: 9,
    recordedAt: expect.any(Date),
    kind: 'model.input_added',
    thread: 'conversation',
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    definitions: { snapshotHash: expect.any(String) },
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      source: 'images',
      from: 4,
    },
    erasable: { status: 'readable', fields: { messages: [], markers: [] } },
  });
});

test('it builds a tool input whose result holds the tools it loads', () => {
  const record = buildMockInputAddedRecord({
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
  });

  expect(record.erasable).toStrictEqual({
    status: 'readable',
    fields: {
      messages: [
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
          loads: ['mcp__nixie__beds_water'],
        },
      ],
    },
  });
});
