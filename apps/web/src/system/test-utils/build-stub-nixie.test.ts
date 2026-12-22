import { expect, test } from 'bun:test';
import { buildStubNixie } from './build-stub-nixie.ts';

test('it answers an operation with its value, and keeps the call', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
  });

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect({ result, calls: stub.calls }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: 'action-stub',
      value: [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
    },
    calls: [{ operation: 'kernel.actors', input: {} }],
  });
});

test('it answers an operation with the whole result given for it', async () => {
  const stub = buildStubNixie(
    {},
    { 'kernel.actors': { kind: 'failed', actionID: 'action-1', reason: 'the shed is locked' } },
  );

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the shed is locked',
  });
});

test('it answers an operation that has no value as unreachable', async () => {
  const stub = buildStubNixie({});

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({ kind: 'unreachable', operation: 'kernel.actors' });
});

test('it answers with the new value of an operation after a change', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [] });

  stub.updateValue('kernel.actors', [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }]);

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: 'action-stub',
    value: [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
  });
});
