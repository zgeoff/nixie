import { expect, test } from 'bun:test';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { createKernelPorts } from './create-kernel-ports.ts';

function setupTest() {
  const ports = createKernelPorts();

  return { ports, start: () => startTestHost({ features: [], ports }) };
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

test('it answers null for a question nixie never asked', async () => {
  const ctx = setupTest();

  const testHost = await ctx.start();

  const asked = await testHost.host.readPorts((wired) =>
    ctx.ports.readAskedAction(wired, QUESTION_SCHEMAS.questionID.parse('question-9')),
  );

  expect(asked).toBeNull();
});
