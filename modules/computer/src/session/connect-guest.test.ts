import { expect, onTestFinished, test } from 'bun:test';
import { encodeMessage, parseFrame, toGuestMessage } from '@heynixie/computer-wire';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { connectGuest } from './connect-guest.ts';

async function setupTest(request: { readonly previewGuest?: string } = {}) {
  const deadline = new AbortController();
  const taking = new AbortController();

  const end = Promise.withResolvers<void>();
  const sent: string[] = [];
  const commands: string[] = [];
  const write = { ask: Promise.resolve() };

  const exit = Promise.resolve({
    code: 0,
    signal: null,
    stderr: { bytes: new Uint8Array(), totalBytes: 0, isCut: false },
  });

  const guest = await connectGuest(
    {
      spawn: (command) => {
        commands.push(...command.argv);

        return Promise.resolve({
          messages: {
            async *[Symbol.asyncIterator]() {
              yield encodeMessage({
                kind: 'ready',
                guest: 'desk',
                isNewDisk: false,
                interruptsOpen: true,
              });

              await end.promise;
            },
          },
          send: (bytes) => {
            const frame = parseFrame(bytes, toGuestMessage);

            if (frame.kind === 'message') {
              sent.push(frame.message.kind);

              if (frame.message.kind === 'ask') {
                return write.ask;
              }
            }

            return Promise.resolve();
          },
          exit,
          stop: () => {
            end.resolve();

            return exit;
          },
        });
      },
    },
    {
      hello: { nixie: 'test', timeZone: 'UTC', locale: null, firstTab: 1, ...request },
      pageChecks: { findRequestRefusal: () => null },
      signal: deadline.signal,
    },
  );

  onTestFinished(() => guest.close());

  return { deadline, taking, sent, guest, write, commands };
}

test.each(['silent', 'stalled write'])(
  'it stops waiting at the original deadline with a %s bridge',
  async (mode) => {
    const ctx = await setupTest();

    ctx.write.ask = mode === 'silent' ? Promise.resolve() : new Promise(() => {});

    const signal = AbortSignal.any([ctx.deadline.signal, ctx.taking.signal]);

    const opening = toSettledResult(
      ctx.guest.ask({ kind: 'open', url: 'https://tide.example/', withPicture: true }, { signal }),
    );

    ctx.taking.abort('take-over');

    await waitForQuiet();

    expect(ctx.sent).toStrictEqual(['hello', 'ask', 'give-up']);

    const deadline = new Error('attempt ended');

    ctx.deadline.abort(deadline);

    await waitForQuiet();

    const result = await Promise.race([opening, Promise.resolve('still waiting')]);

    expect(result).toMatchObject({ status: 'rejected', reason: deadline });
  },
);

test.each([
  { request: {}, command: 'connect' },
  { request: { previewGuest: 'desk' }, command: 'preview' },
])('it chooses $command for $request', async (row) => {
  const ctx = await setupTest(row.request);

  expect(ctx.commands.at(-1)).toBe(row.command);
});
