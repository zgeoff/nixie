import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import { writeTaskSessionNames } from '@heynixie/coding';
import { seedJoinedSession, startTestCodingAPI } from '@heynixie/coding/test-utils';
import { startComputer } from '@heynixie/connectors/computer';
import { buildStubSandboxAdapter } from '@heynixie/connectors/test-utils';
import { sessionCookieName } from '@heynixie/contract';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import type { Sandbox } from '@heynixie/sandbox';
import { buildMockSandboxSpec } from '@heynixie/sandbox/test-utils';
import { nativeWebSocket, waitForCondition } from '@heynixie/testing';
import type { VNCFrame } from '@heynixie/wire/computer';
import { runComputerGuest } from '@heynixie/wire/computer';
import { ignoreRejection } from '@zgeoff/std';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { readSurvivingKeyIDs } from '../test-utils/read-surviving-key-ids';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { startTestComputer } from '../test-utils/start-test-computer';
import type { BootFiles } from '../test-utils/write-boot-files';

interface WatchOptions {
  // holds each wake of the sandbox until the promise settles
  readonly wakeGate?: Promise<void>;
}

function setupTest() {
  return {
    startCodeForget: async () => {
      const seeded: {
        files: BootFiles | null;
        call: { readonly sequence: number; readonly keyID: string } | null;
      } = { files: null, call: null };

      const nixie = await startInProcessNixie({
        beforeStart: async (files, seed) => {
          seeded.files = files;

          seeded.call = await seed.codeCall('conversation', 'call-plum-4');
        },
      });

      const api = await createTestClient(nixie);

      const sandbox = await nixie.guest.adapter.create(
        buildMockSandboxSpec({
          kind: 'code_run',
          toolRoute: false,
          owner: 'code_run:call-plum-4',
        }),
      );

      const files = seeded.files;
      const call = seeded.call;

      invariant(files !== null && call !== null, 'the call was seeded before the start');

      return {
        nixie,
        api,
        sandbox,
        call,
        readSurvivingKeyIDs: () => readSurvivingKeyIDs(files, [call.keyID]),
      };
    },
    startCodingSessionNames: async () => {
      const api = await startTestCodingAPI();
      const laptop = await createDeviceSession(api.context, 'laptop');

      return {
        api,
        client: buildTestClient(api.url, laptop.token),
        proposeMailSend: (thread: string) =>
          withWriteTransaction(api.context.log.writer, (tx) =>
            writeActionProposal(
              tx,
              {
                log: api.context.log,
                clock: api.context.clock,
                definitions: api.context.definitions,
              },
              {
                definitions: api.context.definitions(),
                thread,
                callSequence: 1,
                tool: 'mail.send',
                effects: ['send'],
                cause: 'no_rule',
                input: { to: 'harbour@example.org' },
                destinations: [{ value: 'harbour@example.org' }],
              },
            ),
          ),
      };
    },
    startWorkerPointer: async () => {
      const api = await startTestComputer();
      const laptop = await createDeviceSession(api.context, 'laptop');
      const phone = await createDeviceSession(api.context, 'phone');

      const frames: VNCFrame[] = [];

      const adapter = buildStubSandboxAdapter(async (stdin, stdout) => {
        await runComputerGuest(
          { input: stdin, write: (bytes) => stdout.write(bytes) },
          () => Promise.resolve({ kind: 'closed', ok: true }),
          1_000_000,
          {
            onReady: () => {},
            onVNCFrame: (frame, send) => {
              frames.push(frame);

              if (frame.kind === 'vnc-open') {
                ignoreRejection(
                  send({
                    kind: 'vnc-data',
                    stream: frame.stream,
                    data: new TextEncoder().encode('RFB 003.008\n'),
                  }),
                  'a frame that is not sent never reaches the socket that the test reads',
                );
              }
            },
          },
        );

        return 0;
      });

      const computer = startComputer({
        adapter,
        image: 'computer-image',
        argv: ['guest'],
        homeEnv: { HOME: '/home/computer' },
        legacyHomeEnv: { HOME: '/home/bun' },
        scans: {
          scan: () => Promise.resolve({ kind: 'pass' as const }),
          scanText: () => Promise.resolve({ kind: 'pass' as const }),
          scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
        },
        deniedRanges: [],
        timeZone: 'Pacific/Auckland',
        logger: () => {},
        clock: createFakeClock({ startMs: 0 }),
        turnWaitMs: 100,
      });

      onTestFinished(async () => {
        await computer.stop();
      });

      api.setWatch(computer.watch);
      api.setTakeover(computer.takeover);

      const NativeWebSocket = nativeWebSocket;

      return {
        api,
        computer,
        laptop,
        phone,
        frames,
        openWatch: async (token: string) => {
          const minted = await buildTestClient(api.url, token).computer.watch({
            clientActionID: crypto.randomUUID(),
          });

          const opened = Promise.withResolvers<void>();

          const socket = new NativeWebSocket(
            `ws://127.0.0.1:${new URL(api.url).port}${minted.streamURL}`,
            { headers: { cookie: `${sessionCookieName}=${token}` } },
          );

          socket.binaryType = 'arraybuffer';

          socket.addEventListener('message', () => {
            opened.resolve();
          });

          onTestFinished(() => {
            socket.close();
          });

          await opened.promise;

          const version = new TextEncoder().encode('RFB 003.008\n');

          socket.send(version);
          socket.send(new Uint8Array([1]));
          socket.send(new Uint8Array([1]));

          // A whole-screen update request always passes, so once the guest has seen the marker of one,
          // it has seen every message the viewer sent before it.
          return {
            sendPointer: () => {
              socket.send(new Uint8Array([5, 0, 0, 10, 0, 10]));
            },
            sendMarker: (marker: number) => {
              socket.send(new Uint8Array([3, 0, 0, marker, 0, 0, 0, 1, 0, 1]));
            },
          };
        },
        waitForMarker: (marker: number) =>
          waitForCondition(() =>
            frames.some(
              (frame) =>
                frame.kind === 'vnc-data' && frame.data.length === 10 && frame.data[3] === marker,
            ),
          ),
        countPointerFrames: () =>
          frames.filter(
            (frame) => frame.kind === 'vnc-data' && frame.data.length === 6 && frame.data[0] === 5,
          ).length,
      };
    },
    startWatchRevoke: async (options: WatchOptions = {}) => {
      const api = await startTestComputer();
      const owner = await createDeviceSession(api.context, 'laptop');
      const viewer = await createDeviceSession(api.context, 'phone');

      const clock = createFakeClock({ startMs: 0 });
      const state = { sleeps: 0, wakes: 0 };

      const vnc: { frames: VNCFrame[]; send: ((frame: VNCFrame) => Promise<void>) | null } = {
        frames: [],
        send: null,
      };

      const stub = buildStubSandboxAdapter(async (stdin, stdout) => {
        await runComputerGuest(
          { input: stdin, write: (bytes) => stdout.write(bytes) },
          () => Promise.resolve({ kind: 'closed', ok: true }),
          1_000_000,
          {
            onReady: () => {},
            onVNCFrame: (frame, send) => {
              vnc.frames.push(frame);

              vnc.send = send;

              if (frame.kind === 'vnc-open') {
                ignoreRejection(
                  send({
                    kind: 'vnc-data',
                    stream: frame.stream,
                    data: new TextEncoder().encode('RFB 003.008\n'),
                  }),
                  'a frame that is not sent never reaches the socket that the test reads',
                );
              }
            },
          },
        );

        return 0;
      });

      const adapter = {
        ...stub,
        create: async (spec: Parameters<typeof stub.create>[0]) => {
          const sandbox = await stub.create(spec);

          return {
            ...sandbox,
            suspension: {
              kind: 'memory' as const,
              sleep: () => {
                state.sleeps += 1;

                return Promise.resolve();
              },
              wake: async () => {
                state.wakes += 1;

                await options.wakeGate;
              },
            },
          } satisfies Sandbox;
        },
      };

      const computer = startComputer({
        adapter,
        image: 'computer-image',
        argv: ['guest'],
        homeEnv: { HOME: '/home/computer' },
        legacyHomeEnv: { HOME: '/home/bun' },
        scans: {
          scan: () => Promise.resolve({ kind: 'pass' as const }),
          scanText: () => Promise.resolve({ kind: 'pass' as const }),
          scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
        },
        deniedRanges: [],
        timeZone: 'Pacific/Auckland',
        logger: () => {},
        clock,
        turnWaitMs: 100,
      });

      onTestFinished(async () => {
        await computer.stop();
      });

      api.setWatch(computer.watch);

      const NativeWebSocket = nativeWebSocket;

      return {
        api,
        computer,
        clock,
        state,
        vnc,
        wakeSleepingSandbox: async () => {
          await computer.call({
            request: { op: 'run', argv: ['true'], timeoutSeconds: 5 },
            scan: () => Promise.resolve({ kind: 'pass' as const }),
            scanText: () => Promise.resolve({ kind: 'pass' as const }),
            scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
            timeoutMs: 5000,
          });

          clock.advance(30 * 60 * 1000);

          await waitForCondition(() => state.sleeps === 1);
        },
        watchAs: async (token: string) => {
          const minted = await buildTestClient(api.url, token).computer.watch({
            clientActionID: crypto.randomUUID(),
          });

          const messages: Uint8Array[] = [];
          const closed = Promise.withResolvers<{ code: number }>();

          const socket = new NativeWebSocket(
            `ws://127.0.0.1:${new URL(api.url).port}${minted.streamURL}`,
            { headers: { cookie: `${sessionCookieName}=${token}` } },
          );

          socket.binaryType = 'arraybuffer';

          socket.addEventListener('message', (event) => {
            messages.push(new Uint8Array(z.instanceof(ArrayBuffer).parse(event.data)));
          });

          socket.addEventListener('close', (event) => {
            closed.resolve({ code: event.code });
          });

          onTestFinished(() => {
            socket.close();
          });

          return { messages, closed: closed.promise };
        },
        revoke: () =>
          buildTestClient(api.url, owner.token).sessions.revoke({
            clientActionID: crypto.randomUUID(),
            sessionID: viewer.sessionID,
          }),
        viewer,
      };
    },
  };
}

test('it destroys the code sandbox of a forgotten call, then erases its key and forgets the record, while the code tool is off', async () => {
  const base = setupTest();

  const ctx = await base.startCodeForget();

  await ctx.api.client.conversation.forget({
    clientActionID: crypto.randomUUID(),
    thread: 'conversation',
    sequence: ctx.call.sequence,
  });

  ctx.nixie.signalStop();

  const exit = await ctx.nixie.waitForExit();

  expect({
    isSandboxKept: ctx.nixie.guest.readSandboxIDs().includes(ctx.sandbox.id),
    forgotten: exit.records
      .filter((record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'record')
      .map((record) => Number(record.payload['targetID'])),
    survivingKeyIDs: await ctx.readSurvivingKeyIDs(),
  }).toStrictEqual({ isSandboxKept: false, forgotten: [ctx.call.sequence], survivingKeyIDs: [] });
});

test('it keeps the key and the record when the code sandbox will not go, so the forget runs again', async () => {
  const base = setupTest();

  const ctx = await base.startCodeForget();

  ctx.nixie.guest.failNextDestroy('code_run:call-plum-4', 'the sandbox host refused');

  const forgotten = ctx.api.client.conversation.forget({
    clientActionID: crypto.randomUUID(),
    thread: 'conversation',
    sequence: ctx.call.sequence,
  });

  await expect(forgotten).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });

  ctx.nixie.signalStop();

  const exit = await ctx.nixie.waitForExit();

  expect({
    forgotten: exit.records.filter((record) => record.kind === 'erasure.finished'),
    survivingKeyIDs: await ctx.readSurvivingKeyIDs(),
  }).toStrictEqual({ forgotten: [], survivingKeyIDs: [ctx.call.keyID] });
});

test('#approvals.listItems names the coding session that a task in the chain binds by its short ID', async () => {
  const base = setupTest();

  const ctx = await base.startCodingSessionNames();

  const codingTaskID = await seedJoinedSession(ctx.api.coding, ctx.api.context, {
    id: 'cloud.3f9a1c2e.00000001',
    name: 'login fix',
    state: 'idle',
  });

  const sessionNames = await writeTaskSessionNames(ctx.api.context, [codingTaskID]);
  const shortID = await ctx.proposeMailSend(codingTaskID);
  const listed = await ctx.client.approvals.listItems();

  const item = listed.items.find((entry) => entry.proposal.shortID === shortID);
  const sessionShortID = sessionNames.get(codingTaskID);

  invariant(item !== undefined && sessionShortID !== undefined);

  expect(item.chain).toStrictEqual([
    {
      kind: 'message',
      label: 'Message',
      id: 'conversation',
      name: 'Your message: Join my session.',
    },
    { kind: 'coding', label: 'Coding session', id: sessionShortID, name: 'login fix' },
  ]);
});

test('it drops the pointer of a viewer until its device takes over, and passes it after', async () => {
  const base = setupTest();

  const ctx = await base.startWorkerPointer();
  const watch = await ctx.openWatch(ctx.laptop.token);

  watch.sendPointer();
  watch.sendMarker(1);

  await ctx.waitForMarker(1);

  const before = ctx.countPointerFrames();

  await buildTestClient(ctx.api.url, ctx.laptop.token).computer.takeOver({
    clientActionID: crypto.randomUUID(),
  });

  watch.sendPointer();

  await waitForCondition(() => ctx.countPointerFrames() === 1);

  expect([before, ctx.countPointerFrames(), ctx.computer.takeover.isHeld()]).toStrictEqual([
    0,
    1,
    true,
  ]);
});

test('it drops the pointer of a second device while the first holds the desktop', async () => {
  const base = setupTest();

  const ctx = await base.startWorkerPointer();
  const watch = await ctx.openWatch(ctx.phone.token);

  const owner = buildTestClient(ctx.api.url, ctx.laptop.token);

  await owner.computer.takeOver({ clientActionID: crypto.randomUUID() });

  const refused = buildTestClient(ctx.api.url, ctx.phone.token).computer.takeOver({
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  watch.sendPointer();
  watch.sendMarker(1);

  await ctx.waitForMarker(1);

  await expect(refused).rejects.toMatchObject({ code: 'HELD_ELSEWHERE' });

  expect(ctx.countPointerFrames()).toBe(0);
});

test('it stops passing pointer messages once the device hands the desktop back', async () => {
  const base = setupTest();

  const ctx = await base.startWorkerPointer();
  const watch = await ctx.openWatch(ctx.laptop.token);

  const client = buildTestClient(ctx.api.url, ctx.laptop.token);

  await client.computer.takeOver({ clientActionID: crypto.randomUUID() });

  watch.sendPointer();

  await waitForCondition(() => ctx.countPointerFrames() === 1);

  await client.computer.handBack({ clientActionID: crypto.randomUUID() });

  // the hand-back ends the holder's streams, so the page watches again with a stream of its own
  const watchAgain = await ctx.openWatch(ctx.laptop.token);

  watchAgain.sendPointer();
  watchAgain.sendMarker(2);

  await ctx.waitForMarker(2);

  expect([ctx.countPointerFrames(), ctx.computer.takeover.isHeld()]).toStrictEqual([1, false]);
});

test('it ends a watch that waits on the sandbox wake when its session is revoked', async () => {
  const gate = Promise.withResolvers<void>();
  const base = setupTest();

  const ctx = await base.startWatchRevoke({ wakeGate: gate.promise });

  await ctx.wakeSleepingSandbox();

  const browser = await ctx.watchAs(ctx.viewer.token);

  await waitForCondition(() => ctx.state.wakes === 1);

  await ctx.revoke();

  const closed = await browser.closed;

  gate.resolve();

  await waitForCondition(() => {
    ctx.clock.advance(30 * 60 * 1000);

    return ctx.state.sleeps === 2;
  });

  expect([closed.code, ctx.vnc.frames, ctx.computer.isWatched()]).toStrictEqual([1008, [], false]);
});

test('it ends a streaming watch when its session is revoked, and stops its frames', async () => {
  const base = setupTest();

  const ctx = await base.startWatchRevoke();
  const browser = await ctx.watchAs(ctx.viewer.token);

  await waitForCondition(() => browser.messages.length === 1);

  await ctx.revoke();

  const closed = await browser.closed;

  await waitForCondition(() => ctx.vnc.frames.some((frame) => frame.kind === 'vnc-close'));

  const open = ctx.vnc.frames.find((frame) => frame.kind === 'vnc-open');

  await ctx.vnc.send?.({
    kind: 'vnc-data',
    stream: open?.stream ?? '',
    data: new Uint8Array([1, 2, 3]),
  });

  ctx.clock.advance(30 * 60 * 1000);

  await waitForCondition(() => ctx.state.sleeps === 1);

  expect([closed.code, browser.messages.length, ctx.computer.isWatched()]).toStrictEqual([
    1008,
    1,
    false,
  ]);
});
