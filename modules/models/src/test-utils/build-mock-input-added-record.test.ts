import { expect, test } from 'bun:test';
import { buildMockInputAddedRecord } from './build-mock-input-added-record';

test('it builds a readable notice input, and lets a test override its payload', () => {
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
