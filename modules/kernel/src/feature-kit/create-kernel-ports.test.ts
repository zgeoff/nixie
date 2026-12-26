import { expect, test } from 'bun:test';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Feature } from '../types.ts';
import { createKernelPorts } from './create-kernel-ports.ts';
import { defineFeature } from './define-feature.ts';

function setupTest() {
  const ports = createKernelPorts();

  return {
    ports,
    start: (features: readonly Feature[] = []) => startTestHost({ features, ports }),
  };
}

test('it refuses a read before a host takes the ports, naming the port', () => {
  const ctx = setupTest();

  expect(() => ctx.ports.readStatus()).toThrow(
    'readStatus was called while no running host holds these kernel ports',
  );
});

test('it reads the status that kernel.status returns, and still does after a restart', async () => {
  const ctx = setupTest();

  const testHost = await ctx.start();

  await testHost.capability().act('kernel.pause', {});

  const status = await ctx.ports.readStatus();
  const restarted = await testHost.restart();
  const after = await ctx.ports.readStatus();
  const listed = await restarted.capability().act('kernel.status', {});

  expect({ status, after, listed }).toStrictEqual({
    status: {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 0,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
    after: status,
    listed: { kind: 'done', actionID: expect.any(String), value: status, sources: [] },
  });
});

test('it refuses a read once its host has stopped', async () => {
  const ctx = setupTest();

  const testHost = await ctx.start();

  await testHost.host.stop({ graceMs: 0 });

  expect(() => ctx.ports.readStatus()).toThrow(
    'readStatus was called while no running host holds these kernel ports',
  );
});

test('it refuses a second host while the first one runs', async () => {
  const ctx = setupTest();

  await ctx.start();

  await expect(ctx.start()).rejects.toThrow('these kernel ports belong to a host that still runs');
});

test("it leaves a refused host's features free to start again", async () => {
  const ctx = setupTest();

  const garden = defineFeature()({ name: 'garden', subjects: {}, migrations: [] }).feature({
    operations: {},
  });

  const first = await ctx.start();

  await expect(ctx.start([garden])).rejects.toThrow(
    'these kernel ports belong to a host that still runs',
  );

  await first.host.stop({ graceMs: 0 });

  const retried = await ctx.start([garden]);
  const status = await ctx.ports.readStatus();

  expect({ restoredFrom: retried.host.restoredFrom, status }).toStrictEqual({
    restoredFrom: null,
    status: { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });
});

test('it answers null for a question nixie never asked', async () => {
  const ctx = setupTest();

  const testHost = await ctx.start();

  const asked = await testHost.host.readPorts((wired) =>
    ctx.ports.readAskedAction(wired, {
      questionID: QUESTION_SCHEMAS.questionID.parse('question-9'),
    }),
  );

  expect(asked).toBeNull();
});
