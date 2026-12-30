import { expect, test } from 'bun:test';
import { collectWorkerIDs } from './collect-worker-ids.ts';

test('it gives no worker for an operation that another feature brought', () => {
  const installed = {
    operations: [{ operation: 'mcp.connect' }, { operation: 'orchard.pick', broughtBy: 'mcp' }],
    works: new Set(['mcp.tools']),
  };

  expect(collectWorkerIDs(installed)).toStrictEqual(new Set(['system/mcp']));
});

test('it gives the worker of each feature that has an operation or other work, each once', () => {
  const installed = {
    operations: [{ operation: 'mail.send' }, { operation: 'garden.water' }],
    works: new Set(['mail.poll', 'clock.tick']),
  };

  expect(collectWorkerIDs(installed)).toStrictEqual(
    new Set(['system/mail', 'system/garden', 'system/clock']),
  );
});
