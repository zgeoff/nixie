import { expect, test } from 'bun:test';
import { collectLiveImps } from './collect-live-imps';

test('it gives each imp that nixie created and has not destroyed, in creation order', () => {
  const imps = collectLiveImps([
    {
      sequence: 1,
      kind: 'sandbox.created',
      thread: null,
      stepKey: null,
      payload: { sandboxID: 'nixie-orchard', adapter: 'imp', spec: {} },
    },
    {
      sequence: 2,
      kind: 'sandbox.created',
      thread: null,
      stepKey: null,
      payload: { sandboxID: 'nixie-meadow', adapter: 'imp', spec: {} },
    },
    {
      sequence: 3,
      kind: 'sandbox.destroyed',
      thread: null,
      stepKey: null,
      payload: { sandboxID: 'nixie-orchard', reason: 'destroyed' },
    },
    {
      sequence: 4,
      kind: 'sandbox.created',
      thread: null,
      stepKey: null,
      payload: { sandboxID: 'nixie-hedge', adapter: 'imp', spec: {} },
    },
  ]);

  expect(imps).toStrictEqual(['nixie-meadow', 'nixie-hedge']);
});

test('it leaves out a sandbox of another adapter', () => {
  const imps = collectLiveImps([
    {
      sequence: 1,
      kind: 'sandbox.created',
      thread: null,
      stepKey: null,
      payload: { sandboxID: 'process-orchard', adapter: 'test', spec: {} },
    },
  ]);

  expect(imps).toStrictEqual([]);
});
