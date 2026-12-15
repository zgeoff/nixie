import { expect, test } from 'bun:test';
import type { ExecStream } from '@heynixie/sandbox';
import { waitForCondition } from '@heynixie/testing';
import { encodeComputerMessage } from '@heynixie/wire/computer';
import { createFakeClock } from '@zgeoff/testing/clock';
import { makeGuestSession } from './make-guest-session';

function setupTest() {
  const logged: string[] = [];
  const messages = Promise.withResolvers<IteratorResult<Uint8Array<ArrayBuffer>>>();

  // an output that stays open, as a guest that still lives
  const stream: ExecStream = {
    messages: {
      [Symbol.asyncIterator]: () => ({ next: () => messages.promise }),
    },
    send: () => Promise.reject(new Error('the guest input is closed')),
    exit: new Promise(() => {}),
    stop: () => new Promise(() => {}),
  };

  const startSession = (guestStream: ExecStream, onClosed?: () => void) =>
    makeGuestSession({
      stream: guestStream,
      scans: {
        scan: () => Promise.resolve({ kind: 'pass' as const }),
        scanText: () => Promise.resolve({ kind: 'pass' as const }),
        scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
      },
      clock: createFakeClock({ startMs: 0 }),
      logger: (event) => {
        logged.push(event);
      },
      ...(onClosed === undefined ? {} : { onClosed }),
    });

  return { session: startSession(stream), startSession, logged };
}

test('it keeps a terminal refusal when the browser also sends refused requests', async () => {
  const ctx = setupTest();
  const scans: string[] = [];

  const session = ctx.startSession({
    messages: new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: (controller) => {
        controller.enqueue(encodeComputerMessage({ kind: 'hop', url: 'https://studio.test/' }));
        controller.enqueue(encodeComputerMessage({ kind: 'hop-content', text: 'topic=clay' }));

        controller.enqueue(
          encodeComputerMessage({ kind: 'hop-browser-url', url: 'https://studio.test/' }),
        );

        controller.enqueue(
          encodeComputerMessage({ kind: 'hop-browser-content', text: 'topic=clay' }),
        );

        controller.enqueue(encodeComputerMessage({ kind: 'hop-cookies', text: 'cookie: cart=c1' }));
        controller.enqueue(encodeComputerMessage({ kind: 'failed', ok: false, reason: 'failed' }));
        controller.close();
      },
    }),
    send: () => Promise.resolve(),
    exit: new Promise(() => {}),
    stop: () => new Promise(() => {}),
  });

  const result = await session.exchange({
    request: { op: 'close', tab: 't1' },
    scan: (url, source) => {
      scans.push(`url ${source ?? 'full'} ${url}`);

      return Promise.resolve({ kind: 'refuse', reason: 'address refused' });
    },
    scanText: (text, source) => {
      scans.push(`content ${source ?? 'full'} ${text}`);

      return Promise.resolve({ kind: 'refuse', reason: `${source ?? 'terminal'} content refused` });
    },
    scanCookies: () => Promise.resolve({ kind: 'refuse', reason: 'cookies refused' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'reply',
    reply: { kind: 'failed', ok: false, reason: 'failed' },
    refusal: 'terminal content refused',
  });

  expect(scans).toStrictEqual([
    'url full https://studio.test/',
    'content full topic=clay',
    'url browser https://studio.test/',
    'content browser topic=clay',
  ]);
});

test('it closes a stream whose open the guest never received', async () => {
  const ctx = setupTest();
  const closes: string[] = [];

  ctx.session.openStream({
    onData: () => {},
    onClose: () => {
      closes.push('closed');
    },
  });

  await waitForCondition(() => closes.length === 1);

  expect([closes, ctx.logged]).toStrictEqual([['closed'], ['computer.vnc_send_failed']]);
});

test('it reports the end of the guest stderr when the guest closes its output with no reply', async () => {
  const ctx = setupTest();

  const stderr = new TextEncoder().encode('EADDRINUSE: address already in use\n');

  const session = ctx.startSession({
    messages: new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: (controller) => {
        controller.close();
      },
    }),
    send: () => Promise.resolve(),
    exit: Promise.resolve({
      code: 1,
      signal: null,
      stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
    }),
    stop: () => new Promise(() => {}),
  });

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'the guest closed its output with no reply',
    stderrTail: 'EADDRINUSE: address already in use',
  });
});

test('it reports the end of the guest stderr to a call that comes after the guest ended', async () => {
  const ctx = setupTest();

  const stderr = new TextEncoder().encode('EADDRINUSE: address already in use\n');

  const closed = Promise.withResolvers<void>();

  const session = ctx.startSession(
    {
      messages: new ReadableStream<Uint8Array<ArrayBuffer>>({
        start: (controller) => {
          controller.close();
        },
      }),
      send: () => Promise.reject(new Error('stream closed')),
      exit: Promise.resolve({
        code: 1,
        signal: null,
        stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
      }),
      stop: () => new Promise(() => {}),
    },
    () => {
      closed.resolve();
    },
  );

  await closed.promise;

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'the guest closed its output with no reply',
    stderrTail: 'EADDRINUSE: address already in use',
  });
});

test('it reports the end of the guest stderr when the request cannot be sent to a guest that exited', async () => {
  const ctx = setupTest();

  const stderr = new TextEncoder().encode('the display exited\n');

  const session = ctx.startSession({
    messages: { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) },
    send: () => Promise.reject(new Error('stream closed')),
    exit: Promise.resolve({
      code: 1,
      signal: null,
      stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
    }),
    stop: () => new Promise(() => {}),
  });

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'stream closed',
    stderrTail: 'the display exited',
  });
});

test('it reports the end of the guest stderr when the guest exited before the request and its exit arrives after the send fails', async () => {
  const ctx = setupTest();

  const stderr = new TextEncoder().encode('EADDRINUSE: address already in use\n');

  const exit = Promise.withResolvers<Awaited<ExecStream['exit']>>();

  const session = ctx.startSession({
    messages: { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) },
    send: () => {
      setTimeout(() => {
        exit.resolve({
          code: 1,
          signal: null,
          stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
        });
      }, 0);

      return Promise.reject(new Error('stream closed'));
    },
    exit: exit.promise,
    stop: () => new Promise(() => {}),
  });

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'stream closed',
    stderrTail: 'EADDRINUSE: address already in use',
  });
});

test('it reports the end of the guest stderr to a call that comes after the guest output failed', async () => {
  const ctx = setupTest();

  const stderr = new TextEncoder().encode('EADDRINUSE: address already in use\n');

  const closed = Promise.withResolvers<void>();

  const session = ctx.startSession(
    {
      messages: new ReadableStream<Uint8Array<ArrayBuffer>>({
        start: (controller) => {
          controller.error(new Error('stream closed'));
        },
      }),
      send: () => Promise.resolve(),
      exit: Promise.resolve({
        code: 1,
        signal: null,
        stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
      }),
      stop: () => new Promise(() => {}),
    },
    () => {
      closed.resolve();
    },
  );

  await closed.promise;

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'stream closed',
    stderrTail: 'EADDRINUSE: address already in use',
  });
});

test('it fails with a fixed message when a reply carries a key that the wire does not know', async () => {
  const ctx = setupTest();

  const reply = new TextEncoder().encode(
    JSON.stringify({ kind: 'screenshot', 'secret page text': 1 }),
  );

  const session = ctx.startSession({
    messages: new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: (controller) => {
        controller.enqueue(new Uint8Array(reply));
      },
    }),
    send: () => Promise.resolve(),
    exit: new Promise(() => {}),
    stop: () => new Promise(() => {}),
  });

  const result = await session.exchange({
    request: { op: 'desktopShot' },
    scan: () => Promise.resolve({ kind: 'pass' }),
    scanText: () => Promise.resolve({ kind: 'pass' }),
    scanCookies: () => Promise.resolve({ kind: 'pass' }),
    timeoutMs: 1000,
  });

  expect(result).toStrictEqual({
    kind: 'broken',
    message: 'the guest sent a frame that could not be read',
  });
});
