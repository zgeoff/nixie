import { expect, test } from 'bun:test';
import { buildMockSandbox } from '@heynixie/sandbox/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createAbandonedSandboxes } from './create-abandoned-sandboxes';

function setupTest() {
  const events: [string, Readonly<Record<string, unknown>> | undefined][] = [];

  return {
    events,
    abandoned: createAbandonedSandboxes((event, fields) => {
      events.push([event, fields]);
    }),
  };
}

test('it marks a sandbox as abandoned before its removal ends, and starts the removal', () => {
  const ctx = setupTest();
  const destroys = { count: 0 };

  const sandbox = buildMockSandbox({
    id: 'imp-tides',
    destroy: () => {
      destroys.count += 1;

      return new Promise<void>(() => {});
    },
  });

  ctx.abandoned.remove(sandbox);

  expect({
    isAbandoned: ctx.abandoned.isAbandoned('imp-tides'),
    isOtherAbandoned: ctx.abandoned.isAbandoned('imp-beans'),
    destroys: destroys.count,
  }).toStrictEqual({ isAbandoned: true, isOtherAbandoned: false, destroys: 1 });
});

test('it removes a sandbox once however many times it is marked', () => {
  const ctx = setupTest();
  const destroys = { count: 0 };

  const sandbox = buildMockSandbox({
    id: 'imp-tides',
    destroy: () => {
      destroys.count += 1;

      return new Promise<void>(() => {});
    },
  });

  ctx.abandoned.remove(sandbox);
  ctx.abandoned.remove(sandbox);

  expect(destroys.count).toBe(1);
});

test('it logs a removal that fails and keeps the sandbox marked', async () => {
  const ctx = setupTest();

  const sandbox = buildMockSandbox({
    id: 'imp-tides',
    destroy: () => Promise.reject(new Error('the sandbox host is down')),
  });

  ctx.abandoned.remove(sandbox);

  await waitForCondition(() => ctx.events.length === 1);

  expect({
    events: ctx.events,
    isAbandoned: ctx.abandoned.isAbandoned('imp-tides'),
  }).toStrictEqual({
    events: [
      [
        'sandbox.remove_failed',
        { sandboxID: 'imp-tides', error: 'Error', message: 'the sandbox host is down' },
      ],
    ],
    isAbandoned: true,
  });
});
