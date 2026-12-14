import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startComputer } from '@heynixie/connectors/computer';
import type { DesktopDiskSeed } from '@heynixie/connectors/test-utils';
import {
  buildStubSandboxAdapter,
  makeFolderExec,
  readDiskFiles,
  seedDesktopDisk,
} from '@heynixie/connectors/test-utils';
import { writeRecords } from '@heynixie/log/records';
import { withSandboxCounts } from '@heynixie/models';
import { buildStubModelMeter } from '@heynixie/models/test-utils';
import type { Sandbox } from '@heynixie/sandbox';
import { buildSandboxRecorder } from '@heynixie/sandbox';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { conversationTaskID, taskCreatedCodec } from '@heynixie/tasks/task';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { startDataLog } from '../test-utils/start-data-log';
import { removeSweptSandboxes } from './remove-swept-sandboxes';

async function setupTest() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-restart-sweep-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const keyBytes = crypto.getRandomValues(new Uint8Array(32));

  const data = await startDataLog({
    dataDir,
    deploymentKey: Buffer.from(keyBytes).toString('base64'),
    clock: createFakeClock({ startMs: 1_000_000 }),
  });

  onTestFinished(() => data.writer.stop());

  const context = data.context;
  const recorder = buildSandboxRecorder({ log: context.log, definitions: context.definitions });
  const destroyed: string[] = [];

  const adapter = {
    id: 'stub',
    list: async (owner: string) => {
      const rows = await recorder.list('stub', owner);

      return rows.map((row) => ({
        id: row.sandboxID,
        spec: row.spec,
        destroy: () => {
          destroyed.push(row.sandboxID);

          return Promise.resolve();
        },
      }));
    },
  };

  // an adapter whose sandboxes keep real disks, which a computer copies from one image to the next
  const disks = await mkdtemp(join(tmpdir(), 'nixie-restart-disks-'));

  onTestFinished(() => rm(disks, { recursive: true, force: true }));

  const diskAdapter = buildStubSandboxAdapter(() => Promise.resolve(0), {
    exec: makeFolderExec(disks),
  });

  return {
    context,
    adapter,
    diskAdapter,
    destroyed,
    disks,
    startComputerOn: (image: string) => {
      const computer = startComputer({
        adapter: diskAdapter,
        image,
        argv: ['guest'],
        scans: {
          scan: () => Promise.resolve({ kind: 'pass' as const }),
          scanText: () => Promise.resolve({ kind: 'pass' as const }),
          scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
        },
        deniedRanges: [],
        timeZone: 'UTC',
        logger: () => {},
      });

      onTestFinished(() => computer.stop());

      return computer;
    },
    seed: {
      ...buildTaskSeeder({ context }),

      desktopDisk: async (input: DesktopDiskSeed) => {
        const sandbox = await seedDesktopDisk({ adapter: diskAdapter, root: disks }, input);

        await recorder.write({
          event: 'created',
          sandboxID: sandbox.id,
          adapter: 'stub',
          spec: sandbox.spec,
        });

        return sandbox;
      },

      // a started task of an earlier release, whose record names no runner
      unrunnerTask: (taskID: string) =>
        writeRecords(context.log, [
          {
            kind: 'task.created',
            definitions: context.definitions(),
            thread: taskID,
            payload: taskCreatedCodec.encode({
              taskID,
              isConversation: false,
              state: 'ready',
              startedBy: conversationTaskID,
            }),
          },
        ]),
      sandbox: (owner: string, image?: string) =>
        recorder.write({
          event: 'created',
          sandboxID: `sandbox-of-${owner}`,
          adapter: 'stub',
          spec: buildMockSandboxSpec({ owner, ...(image === undefined ? {} : { image }) }),
        }),

      // a sandbox that an adapter holds, with the record of its creation
      recordedSandbox: (adapterID: string, sandbox: Pick<Sandbox, 'id' | 'spec'>) =>
        recorder.write({
          event: 'created',
          sandboxID: sandbox.id,
          adapter: adapterID,
          spec: sandbox.spec,
        }),
    },
  };
}

test('it spares the sandboxes of the conversation and each open started task, with a stored runner or none, and removes the rest, such as the old checker', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.conversationStep();
  const stored = await ctx.seed.task({ starter: step.claim, name: 'Tide tables', brief: 'Tides.' });
  const closed = await ctx.seed.closedTask({ starter: step.claim, name: 'Moon', brief: 'Moon.' });

  await ctx.seed.unrunnerTask('k3vq8m2xpa');

  await Promise.all(
    [conversationTaskID, 'checker', stored, 'k3vq8m2xpa', closed, 'a-stranger'].map((owner) =>
      ctx.seed.sandbox(owner),
    ),
  );

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.adapter,
    currentImages: [],
  });

  expect(ctx.destroyed).toIncludeSameMembers([
    'sandbox-of-checker',
    `sandbox-of-${closed}`,
    'sandbox-of-a-stranger',
  ]);
});

test('it removes the conversation disk on a retired image before the runner starts', async () => {
  const ctx = await setupTest();

  await ctx.seed.sandbox(conversationTaskID, 'retired-guest');

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.adapter,
    currentImages: ['loop'],
  });

  expect(ctx.destroyed).toStrictEqual([`sandbox-of-${conversationTaskID}`]);
});

test("it removes the leftover sandbox of an earlier release's worker run", async () => {
  const ctx = await setupTest();

  const owner = 'worker_run:0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60';

  await ctx.seed.sandbox(owner);

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.adapter,
    currentImages: [],
  });

  expect(ctx.destroyed).toStrictEqual([`sandbox-of-${owner}`]);
});

test("it removes the leftover sandbox of an earlier release's worker run through the spend counts while the gateway is down", async () => {
  const ctx = await setupTest();

  const sandboxes = buildStubSandboxes();
  const gateway = buildStubModelMeter();

  gateway.readSandbox.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });
  gateway.removeSandbox.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const leftover = await sandboxes.adapter.create(
    buildMockSandboxSpec({
      kind: 'worker',
      owner: 'worker_run:4e1a7c9d-2b6f-4d3e-8a5c-9f0b1d2e3c4a',
    }),
  );

  await ctx.seed.recordedSandbox(sandboxes.adapter.id, leftover);

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: withSandboxCounts(sandboxes.adapter, { gateway, log: () => {} }),
    currentImages: [],
  });

  expect(sandboxes.destroyed).toStrictEqual([leftover.id]);
});

test('it keeps the browser and shell sandboxes of an earlier release on images the manifest no longer lists', async () => {
  const ctx = await setupTest();

  await Promise.all([
    ctx.seed.sandbox('computer-browser', 'nixie-browser-old'),
    ctx.seed.sandbox('computer-shell', 'nixie-shell-old'),
    ctx.seed.sandbox('a-stranger', 'nixie-browser-old'),
  ]);

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.adapter,
    currentImages: ['nixie-computer-new'],
  });

  expect(ctx.destroyed).toStrictEqual(['sandbox-of-a-stranger']);
});

test('it keeps the desktop sandbox of a computer that is off, whatever its image', async () => {
  const ctx = await setupTest();

  await Promise.all([
    ctx.seed.sandbox('computer-desktop', 'nixie-computer-old'),
    ctx.seed.sandbox('a-stranger', 'nixie-browser-old'),
  ]);

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.adapter,
    currentImages: ['nixie-fetch-new'],
  });

  expect(ctx.destroyed).toStrictEqual(['sandbox-of-a-stranger']);
});

test('it keeps the desktop sandbox of a computer that is on when its image is no longer current', async () => {
  const ctx = await setupTest();
  const old = await ctx.seed.desktopDisk({ image: 'nixie-computer-old', files: {} });

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.diskAdapter,
    currentImages: ['nixie-computer-new'],
  });

  expect(ctx.diskAdapter.destroyed).not.toContain(old.id);
});

test('it copies the desktop disk to the new image on the first call after the sweep', async () => {
  const ctx = await setupTest();

  await ctx.seed.desktopDisk({
    image: 'nixie-computer-old',
    files: { '/home/stub/files/note.txt': 'tide times' },
  });

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.diskAdapter,
    currentImages: ['nixie-computer-new'],
  });

  await ctx.startComputerOn('nixie-computer-new').settleMove();

  const created = ctx.diskAdapter.created.at(-1);

  invariant(created);

  const disk = await readDiskFiles(ctx.disks, created.id);

  expect(disk).toStrictEqual([['/home/stub/files/note.txt', 'tide times']]);
});

test('it destroys the old desktop sandbox only after its disk is copied', async () => {
  const ctx = await setupTest();
  const old = await ctx.seed.desktopDisk({ image: 'nixie-computer-old', files: {} });

  await removeSweptSandboxes(ctx.context, {
    logger: () => {},
    adapter: ctx.diskAdapter,
    currentImages: ['nixie-computer-new'],
  });

  await ctx.startComputerOn('nixie-computer-new').settleMove();

  expect(ctx.diskAdapter.destroyed).toStrictEqual([old.id]);
});
