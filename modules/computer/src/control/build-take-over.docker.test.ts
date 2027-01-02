import { expect, onTestFinished, test } from 'bun:test';
import { CONNECT_ARGV, MAX_FRAME_BYTES } from '@heynixie/computer-wire';
import { startExecStream } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { $ } from 'bun';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const image = process.env['NIXIE_COMPUTER_IMAGE'];

  // The desktop has no outside network. Its proxy serves a shop that starts a
  // fetch after the document commits and never gets the answer.
  const shop = `
  Bun.serve({
    hostname: '127.0.0.1',
    port: 8903,
    async fetch(request) {
      if (new URL(request.url).pathname === '/waiting') {
        await Bun.write('/tmp/arrived', 'yes');
        return new Promise(() => {});
      }
      return new Response('<title>Tide shop</title><h1>Order a tide table</h1><script>fetch("/waiting")</script>', {
        headers: { 'Content-Type': 'text/html' }
      });
    }
  });
`;

  const started =
    await $`docker run --detach --init --privileged --network none --entrypoint bun ${image} -e ${shop}`.text();

  const id = started.trim();

  onTestFinished(async () => {
    await $`docker rm --force --volumes ${id}`.quiet();
  });

  const host = await startComputerHost({
    wrapStream: () => {
      const bridge = Bun.spawn(['docker', 'exec', '--interactive', id, ...CONNECT_ARGV], {
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const readExit = async () => ({ code: await bridge.exited, signal: null });

      return startExecStream(
        {
          stdout: bridge.stdout,
          stderr: bridge.stderr,
          write: async (bytes) => {
            await bridge.stdin.write(bytes);
            await bridge.stdin.flush();
          },
          closeStdin: async () => {
            await bridge.stdin.end();
          },
          stop: () => {
            void bridge.stdin.end();
          },
          exit: readExit(),
        },
        MAX_FRAME_BYTES,
      );
    },
  });

  return { ...host, id };
}

test.skipIf(process.env['NIXIE_COMPUTER_IMAGE'] === undefined)(
  'it keeps the committed shop across a take-over through the guest bridge',
  async () => {
    const ctx = await setupTest();
    const page = await ctx.openPage();

    // The first open has used nothing yet, so the ask is what names the thread that hears.
    await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

    const opening = ctx.assistant.act('computer.browser-open', {
      url: 'http://tide-shop.example/',
    });

    await waitFor(async () => {
      const arrived = await $`docker exec ${ctx.id} test -f /tmp/arrived`.quiet().nothrow();

      expect(arrived.exitCode).toBe(0);
    });

    const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
    const opened = await opening;
    const returned = await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });
    const heard = await ctx.readHeard();
    const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

    // Hand-back names the tab but cannot give a failed first open a right to use the desktop.
    expect(read).toMatchObject({
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: 'no page is open, so open one with computer_browser_open first',
      },
    });

    expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'taken-over' } });
    expect(taken.kind).toBe('done');
    expect(returned.kind).toBe('done');

    expect(heard.at(-1)).toMatchObject({
      type: 'computer.handedBack',
      value: {
        tabs: 't1 http://tide-shop.example',
        front: 'browser tab t1',
        text: expect.stringContaining('Order a tide table'),
      },
    });
  },
);
