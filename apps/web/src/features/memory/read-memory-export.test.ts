import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readMemoryExport } from './read-memory-export.ts';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it reads every state to its last page, with the history', async () => {
  const listed = { kind: 'item' as const, item: buildMockMemoryItem() };

  const stub = buildStubNixie({
    'memory.list': {
      items: [listed],
      total: 2,
      after: 'item-1',
      core: { items: 0, tokens: 0, budgetTokens: 2000 },
    },
  });

  const first = stub.hold('memory.list');
  const reading = readMemoryExport(stub.nixie, new AbortController().signal);

  await waitFor(() => {
    expect(stub.calls).toHaveLength(1);
  });

  const second = stub.hold('memory.list');

  first.resolve();

  await waitFor(() => {
    expect(stub.calls).toHaveLength(2);
  });

  stub.updateValue('memory.list', {
    items: [listed],
    total: 1,
    after: null,
    core: { items: 0, tokens: 0, budgetTokens: 2000 },
  });

  second.resolve();

  const file = await reading;

  expect({
    counts: [file.active.length, file.retired.length, file.forgotten.length],
    asked: stub.calls.map((call) => call.input),
  }).toStrictEqual({
    counts: [2, 1, 1],
    asked: [
      { state: 'active', includeHistory: true },
      { state: 'active', includeHistory: true, after: 'item-1' },
      { state: 'retired', includeHistory: true },
      { state: 'forgotten', includeHistory: true },
    ],
  });
});

test('it stops at the next page, and gives no file, once the page is taken away', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 0,
      after: null,
      core: { items: 0, tokens: 0, budgetTokens: 2000 },
    },
  });

  const controller = new AbortController();

  const gate = stub.hold('memory.list');
  const reading = readMemoryExport(stub.nixie, controller.signal);

  controller.abort();
  gate.resolve();

  await expect(reading).rejects.toThrow();
});
