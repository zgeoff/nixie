import { expect, onTestFinished, test } from 'bun:test';
import { startExecStream } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { $ } from 'bun';
import type { FakeUserPage } from '../test-utils/open-user-page.ts';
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
    wrapStream: (_stream, command) => {
      const bridge = Bun.spawn(['docker', 'exec', '--interactive', id, ...command.argv], {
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
        command.maxMessageBytes,
      );
    },
  });

  const version = new TextEncoder().encode('RFB 003.008\n');

  const readPicture = async (page: FakeUserPage) => {
    await waitFor(() => {
      expect(page.screen).toStrictEqual([...version]);
    });

    page.receive(new Uint8Array([...version, 1, 1]));

    // The first 42 bytes include the length of the server name.
    await waitFor(() => {
      expect(page.screen.length).toBeGreaterThanOrEqual(42);
    });

    const nameLength = new DataView(new Uint8Array(page.screen).buffer).getUint32(38);

    const firstUpdate = 42 + nameLength;

    // Ask for a 16 by 16 square in the default raw format.
    page.receive(new Uint8Array([3, 0, 0, 0, 0, 0, 0, 16, 0, 16]));

    await waitFor(() => {
      expect(page.screen.length).toBeGreaterThanOrEqual(firstUpdate + 16 + 16 * 16 * 4);
    });
  };

  return { ...host, id, readPicture };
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

test.skipIf(process.env['NIXIE_COMPUTER_IMAGE'] === undefined)(
  'it shows the active computer in two previews and lets the guest go to sleep',
  async () => {
    const ctx = await setupTest();
    const run = await ctx.assistant.act('computer.run', { command: 'pwd' });

    expect(run.kind).toBe('done');

    await ctx.runWorker('computer.stay-awake');

    const [first, second] = await Promise.all([
      ctx.openPage({ preview: true }),
      ctx.openPage({ preview: true }),
    ]);

    first.receive(JSON.stringify(first.news[0]));
    second.receive(JSON.stringify(second.news[0]));

    await Promise.all([ctx.readPicture(first), ctx.readPicture(second)]);

    ctx.clock.advance(30 * 60_000);

    await ctx.runWorker('computer.stay-awake');

    expect([first.news, second.news]).toStrictEqual([
      [{ kind: 'preview', generation: 1 }, { kind: 'idle' }],
      [{ kind: 'preview', generation: 1 }, { kind: 'idle' }],
    ]);
  },
);

test.skipIf(process.env['NIXIE_COMPUTER_IMAGE'] === undefined)(
  'it keeps the live viewer in control when a preview arrives and leaves',
  async () => {
    const ctx = await setupTest();
    const page = await ctx.openPage();

    await ctx.readPicture(page);

    const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
    const preview = await ctx.openPage({ preview: true });

    preview.receive(JSON.stringify(preview.news[0]));

    await ctx.readPicture(preview);

    preview.close();

    const returned = await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

    expect({
      pageClosed: page.readIsClosed(),
      holder: page.news,
      preview: preview.news,
      taken: taken.kind,
      returned: returned.kind,
    }).toStrictEqual({
      pageClosed: false,
      holder: [
        { kind: 'control', holder: 'nobody' },
        { kind: 'control', holder: 'here' },
        { kind: 'control', holder: 'nobody' },
      ],
      preview: [{ kind: 'preview', generation: 1 }],
      taken: 'done',
      returned: 'done',
    });
  },
);
