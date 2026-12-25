import { expect, test } from 'bun:test';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { buildHistoryImports, pickEventIDs } from './build-history-imports.ts';

test('#pickEventIDs keeps a record key UUID as the event ID', () => {
  const records = [buildV1Record({ sequence: 3, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' })];

  expect(pickEventIDs(records, () => 'fresh')).toStrictEqual(
    new Map([[3, '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10']]),
  );
});

test.each([
  ['no key', null],
  ['a key family member', 'item-1/child-2'],
])('#pickEventIDs gives a record with %s a fresh ID', (_case, keyID) => {
  const records = [buildV1Record({ sequence: 3, keyID })];

  expect(pickEventIDs(records, () => 'fresh')).toStrictEqual(new Map([[3, 'fresh']]));
});

test('#pickEventIDs gives fresh IDs to records that share a key', () => {
  const records = [
    buildV1Record({ sequence: 3, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' }),
    buildV1Record({ sequence: 4, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' }),
  ];

  const fresh = ['fresh-a', 'fresh-b'];

  expect(pickEventIDs(records, () => fresh.shift() ?? 'none')).toStrictEqual(
    new Map([
      [3, 'fresh-a'],
      [4, 'fresh-b'],
    ]),
  );
});

test('#buildHistoryImports keeps the sequence, time, thread, parent and clear fields of a readable record', () => {
  const imports = buildHistoryImports({
    records: [
      buildV1Record({ sequence: 2, kind: 'owner_message', contentSource: 'owner', keyID: 'k-2' }),
      buildV1Record({
        sequence: 5,
        recordedAtMs: 5000,
        kind: 'tool_called',
        parent: 2,
        stepKey: 'step-1',
        payload: '{"tool":"synthetic.send"}',
        keyID: 'k-5',
      }),
    ],
    eventIDs: new Map([
      [2, 'event-2'],
      [5, 'event-5'],
    ]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([
      [2, { kind: 'present' }],
      [5, { kind: 'present' }],
    ]),
    opened: new Map([
      [2, { fields: { text: 'SYNTH-alpha' }, attachments: [] }],
      [5, { fields: { args: 'SYNTH-gamma' }, attachments: [new Uint8Array([1, 2])] }],
    ]),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imports[1]).toStrictEqual({
    eventID: 'event-5',
    seq: 5,
    atMs: 5000,
    actorID: 'assistant-actor',
    kind: 'history.tool_called',
    subject: { type: 'history.thread', id: 'conversation' },
    references: [{ role: 'parent', target: { type: 'event', id: 'event-2' } }],
    clear: {
      v1: {
        sequence: 5,
        kind: 'tool_called',
        snapshotHash: '0'.repeat(64),
        stepKey: 'step-1',
        keyID: 'k-5',
      },
    },
    content: {
      kind: 'present',
      payload: { fields: { args: 'SYNTH-gamma' }, payload: { tool: 'synthetic.send' } },
      attachments: [{ attachmentID: 'event-5:0', bytes: new Uint8Array([1, 2]) }],
    },
  });
});

test('#buildHistoryImports gives the owner actor to a record the owner wrote', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 2, kind: 'owner_message', contentSource: 'owner' })],
    eventIDs: new Map([[2, 'event-2']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map(),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.actorID).toBe('owner-actor');
});

test('#buildHistoryImports names the subject of a record with no thread by its random event ID, never its sequence', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 9, kind: 'place.saved', thread: null })],
    eventIDs: new Map([[9, 'event-9']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map(),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.subject).toStrictEqual({ type: 'history.record', id: 'event-9' });
});

test('#buildHistoryImports imports a forgotten record as erased at the erasure finish, with no v1 payload or decision', () => {
  const [imported] = buildHistoryImports({
    records: [
      buildV1Record({
        sequence: 6,
        payload: '{"text":"SYNTH-erased"}',
        decision: '{"outcome":"allow","destinations":[{"destination":"SYNTH-address"}]}',
        keyID: 'k-6',
      }),
    ],
    eventIDs: new Map([[6, 'event-6']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[6, { kind: 'forgotten', erasedAtMs: 9000 }]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.content).toStrictEqual({ kind: 'erased', erasedAtMs: 9000 });
  expect(JSON.stringify(imported)).not.toContain('SYNTH');
});

test('#buildHistoryImports imports a discarded transcript record as erased at an unknown time', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 6, kind: 'model.message', keyID: 'k-6' })],
    eventIDs: new Map([[6, 'event-6']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[6, { kind: 'discarded' }]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect({ content: imported?.content, keyGone: imported?.clear?.['v1'] }).toMatchObject({
    content: { kind: 'erased', erasedAtMs: null },
    keyGone: { keyGone: 'discarded' },
  });
});

test('#buildHistoryImports seals the v1 payload and decision of an unsealed record, and keeps only structural columns in the clear', () => {
  const [imported] = buildHistoryImports({
    records: [
      buildV1Record({
        sequence: 1,
        kind: 'task.created',
        payload: '{"taskID":"SYNTH-t-1"}',
        decision: '{"outcome":"deny","autoMode":{"reason":"SYNTH-reason"}}',
        promptCause: 'ask_rule',
        approvalID: 'approval-1',
        actionHash: 'SYNTH-action-hash',
      }),
    ],
    eventIDs: new Map([[1, 'event-1']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map(),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.content).toStrictEqual({
    kind: 'present',
    payload: {
      payload: { taskID: 'SYNTH-t-1' },
      decision: { outcome: 'deny', autoMode: { reason: 'SYNTH-reason' } },
      actionHash: 'SYNTH-action-hash',
    },
    attachments: [],
  });

  expect(JSON.stringify(imported?.clear)).not.toContain('SYNTH');

  expect(imported?.clear).toMatchObject({
    v1: { promptCause: 'ask_rule', approvalID: 'approval-1' },
  });
});

test('#buildHistoryImports keeps a v1 key ID as the key ID when it is the event ID', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 2, keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10' })],
    eventIDs: new Map([[2, '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[2, { kind: 'present' }]]),
    opened: new Map([[2, { fields: { text: 'SYNTH-alpha' }, attachments: [] }]]),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.content).toStrictEqual({
    kind: 'present',
    payload: { fields: { text: 'SYNTH-alpha' }, payload: {} },
    attachments: [],
    keyID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10',
  });
});

test('#buildHistoryImports keeps the place of a record whose key is lost as an erased event with no erasure time', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 6, keyID: 'k-6', payload: '{"text":"SYNTH-lost"}' })],
    eventIDs: new Map([[6, 'event-6']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[6, { kind: 'lost' }]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect({ content: imported?.content, keyGone: imported?.clear?.['v1'] }).toMatchObject({
    content: { kind: 'erased', erasedAtMs: null },
    keyGone: { keyGone: 'lost' },
  });

  expect(JSON.stringify(imported)).not.toContain('SYNTH');
});

test('#buildHistoryImports keeps the parent reference of a record that cites one whose key is lost', () => {
  const imports = buildHistoryImports({
    records: [
      buildV1Record({ sequence: 3, keyID: 'k-3' }),
      buildV1Record({ sequence: 4, parent: 3 }),
    ],
    eventIDs: new Map([
      [3, 'event-3'],
      [4, 'event-4'],
    ]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[3, { kind: 'lost' }]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imports.map((imported) => [imported.content.kind, imported.references])).toStrictEqual([
    ['erased', []],
    ['present', [{ role: 'parent', target: { type: 'event', id: 'event-3' } }]],
  ]);
});

test('#buildHistoryImports throws on a contradicted key the source check should have refused', () => {
  const inputs = {
    records: [buildV1Record({ sequence: 6, keyID: 'k-6' })],
    eventIDs: new Map([[6, 'event-6']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[6, { kind: 'contradicted' } as const]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  };

  expect(() => buildHistoryImports(inputs)).toThrow();
});

test('#buildHistoryImports imports a kind no supported v1 release registers as unrecognised history, with its v1 kind in the clear', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 4, kind: 'synthetic.later_kind' })],
    eventIDs: new Map([[4, 'event-4']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map(),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect({ kind: imported?.kind, clear: imported?.clear }).toStrictEqual({
    kind: 'history.unrecognised',
    clear: { v1: expect.objectContaining({ sequence: 4, kind: 'synthetic.later_kind' }) },
  });
});

test('#buildHistoryImports adds the references a feature importer gives for a record after its parent', () => {
  const [, imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 1 }), buildV1Record({ sequence: 2, parent: 1 })],
    eventIDs: new Map([
      [1, 'event-1'],
      [2, 'event-2'],
    ]),
    extraReferences: new Map([
      [2, [{ role: 'copies', target: { type: 'reminders.reminder', id: 'reminder-1' } }]],
    ]),
    payloads: new Map(),
    keyStates: new Map(),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.references).toStrictEqual([
    { role: 'parent', target: { type: 'event', id: 'event-1' } },
    { role: 'copies', target: { type: 'reminders.reminder', id: 'reminder-1' } },
  ]);
});

test('#buildHistoryImports imports a forgotten record with no key as erased, with none of its v1 columns sealed', () => {
  const [imported] = buildHistoryImports({
    records: [buildV1Record({ sequence: 2, payload: '{"text":"SYNTH-forgotten"}' })],
    eventIDs: new Map([[2, 'event-2']]),
    extraReferences: new Map(),
    payloads: new Map(),
    keyStates: new Map([[2, { kind: 'forgotten', erasedAtMs: 7000 }]]),
    opened: new Map(),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.content).toStrictEqual({ kind: 'erased', erasedAtMs: 7000 });
  expect(JSON.stringify(imported)).not.toContain('SYNTH');
});

test('#buildHistoryImports keeps nothing of a record but the payload that an importer gives for it', () => {
  const [imported] = buildHistoryImports({
    records: [
      buildV1Record({
        sequence: 4,
        kind: 'rules.runtime_changed',
        thread: null,
        payload: '{"ruleID":"r-1","sentence":"SYNTH-list"}',
        decision: '{"outcome":"allow","destinations":["SYNTH-place"]}',
        actionHash: 'SYNTH-hash',
        keyID: 'k-4',
      }),
    ],
    eventIDs: new Map([[4, 'event-4']]),
    extraReferences: new Map(),
    payloads: new Map([[4, { ruleID: 'r-1' }]]),
    keyStates: new Map([[4, { kind: 'present' }]]),
    opened: new Map([
      [4, { fields: { name: 'SYNTH-name' }, attachments: [new Uint8Array([1, 2])] }],
    ]),
    actors: { ownerID: 'owner-actor', assistantID: 'assistant-actor' },
  });

  expect(imported?.content).toStrictEqual({
    kind: 'present',
    payload: { payload: { ruleID: 'r-1' } },
    attachments: [],
  });
});
