import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { COMPUTER_IMAGE, startTestComputer } from './test-utils/start-test-computer.ts';

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it keeps a page that one bridge opened for the next bridge',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    const ready = await first.greet();

    await first.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await first.close();

    const second = ctx.openBridge();

    const again = await second.greet();
    const reply = await second.ask({ kind: 'read', tab: 't1', withPicture: true });

    expect([ready.isNewDisk, again.isNewDisk, again.guest === ready.guest]).toStrictEqual([
      true,
      false,
      true,
    ]);

    expect(reply).toMatchObject({
      kind: 'page',
      page: { tab: 't1', title: 'Garden', picture: { base64: expect.any(String) } },
      front: { kind: 'browser', tab: 't1', address: 'http://garden.example/', title: 'Garden' },
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it closes the browser in order at a signal to end, and leaves nothing running',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    const ready = await first.greet();

    await first.ask({ kind: 'open', url: 'http://garden.example/keep', withPicture: false });
    await first.close();
    await ctx.run('pkill --signal TERM --full "[g]uest.js serve"');

    await waitFor(
      async () => {
        const left = await ctx.run(
          'ps -eo user:20,args | grep -E "^(chrome|screen|terminal)|[g]uest.js"',
        );

        expect(left).toBe('');
      },
      { timeoutMs: 9000 },
    );

    const second = ctx.openBridge();

    const next = await second.greet();

    await second.ask({ kind: 'open', url: 'http://garden.example/other', withPicture: false });

    const arrived = await ctx.readArrived();

    expect(next.guest).not.toBe(ready.guest);
    expect(arrived.at(-1)).toBe('8903 http://garden.example/other bed=north');
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it starts a new guest beside an earlier one that still runs',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    const ready = await first.greet();

    await first.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await ctx.run('rm /run/nixie-guest/guest.sock');

    const second = ctx.openBridge();

    const next = await second.greet();

    const reply = await second.ask({
      kind: 'open',
      url: 'http://garden.example/other',
      withPicture: false,
    });

    const guests = await ctx.run('pgrep --count --full "[g]uest.js serve"');

    expect([next.guest === ready.guest, guests]).toStrictEqual([false, '1']);
    expect(reply).toMatchObject({ kind: 'page', page: { title: 'Shed' } });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it ends for another nixie, and a new guest takes its place',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    const ready = await first.greet('nixie-one');

    const second = ctx.openBridge();

    const next = await second.greet('nixie-two');

    expect(next.guest).not.toBe(ready.guest);
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)('it ends when its display exits', async () => {
  const ctx = await startTestComputer();

  const bridge = ctx.openBridge();

  await bridge.greet();
  await ctx.run('pkill Xvfb');

  await waitFor(async () => {
    const guest = await ctx.run('pgrep --full "[g]uest.js serve" || echo none');

    expect(guest).toEndWith('none');
  });

  const log = await ctx.readGuestLog();

  expect(log).toInclude('the display exited');
});

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it lets the terminal out by its proxy alone',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const run = async (command: string): Promise<string> => {
      const reply = await bridge.ask({
        kind: 'run',
        command,
        timeLimitMs: 5000,
        maxOutputBytes: 10_000,
      });

      return reply.kind === 'ran' ? `${reply.stdout.text}|${String(reply.exitCode)}` : reply.kind;
    };

    const results = [
      await run('curl --silent http://garden.example/other'),
      await run('curl --silent --noproxy "*" http://127.0.0.1:8903/'),
      await run('curl --silent --noproxy "*" http://127.0.0.1:8902/'),
      await run('DISPLAY=:99 xwininfo -root 2>/dev/null'),
      await run('ls /home/computer/profile 2>/dev/null'),
      await run('ls /run/nixie-guest 2>/dev/null'),
      await run('id --user --name; pwd'),
    ];

    expect(results).toStrictEqual([
      '<title>Shed</title><h1>Tools</h1>|0',
      '|7',
      '|7',
      '|1',
      '|2',
      '|2',
      'root\n/home/computer/files\n|0',
    ]);

    const arrived = await ctx.readArrived();

    expect(arrived).toStrictEqual(['8902 http://garden.example/other']);
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it holds the commands to 512 MiB of memory in a container that limits no group yet',
  async () => {
    const ctx = await startTestComputer();
    const before = await ctx.run('cat /sys/fs/cgroup/cgroup.subtree_control');

    const bridge = ctx.openBridge();

    await bridge.greet();

    const heavy = await bridge.ask({
      kind: 'run',
      command: 'python3 -c "print(len(b\'x\' * 700_000_000))"',
      timeLimitMs: 9000,
      maxOutputBytes: 1000,
    });

    const limit = await ctx.run('cat /sys/fs/cgroup/nixie-terminal/memory.max');
    const next = await bridge.ask({ kind: 'read-file', path: 'none.txt', maxBytes: 10 });

    expect([before, limit]).toStrictEqual(['', String(512 * 1024 * 1024)]);
    expect(heavy).not.toMatchObject({ kind: 'ran', exitCode: 0 });
    expect(next).toMatchObject({ kind: 'stopped', reason: 'missing' });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it types and clicks on the screen, and refuses the terminal',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const opened = await bridge.ask({
      kind: 'open',
      url: 'http://garden.example/type',
      withPicture: false,
    });

    const shown = {
      kind: 'browser',
      tab: 't1',
      page: 1,
      address: 'http://garden.example/type',
    } as const;

    const clicked = await bridge.ask({
      kind: 'screen-click',
      x: 640,
      y: 500,
      button: 'left',
      expect: shown,
    });

    const typed = await bridge.ask({
      kind: 'screen-type',
      typed: { kind: 'text', text: 'water at noon' },
      expect: shown,
    });

    const moved = await bridge.ask({
      kind: 'screen-click',
      x: 640,
      y: 500,
      button: 'left',
      expect: { ...shown, page: 7 },
    });

    const bar = await bridge.ask({
      kind: 'screen-click',
      x: 640,
      y: 20,
      button: 'left',
      expect: shown,
    });

    const read = await bridge.ask({ kind: 'read', tab: 't1', withPicture: false });

    expect([opened.kind, clicked.kind]).toStrictEqual(['page', 'screen']);

    expect(typed).toMatchObject({
      kind: 'screen',
      picture: { base64: expect.stringMatching(/^\/9j\//u), width: 1280, height: 800 },
    });

    expect(moved).toMatchObject({ kind: 'stopped', reason: 'moved', mayHaveActed: false });
    expect(bar).toMatchObject({ kind: 'stopped', reason: 'address-bar', mayHaveActed: false });

    expect(read).toMatchObject({
      kind: 'page',
      page: { controls: [{ name: 'Note', value: 'water at noon' }] },
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it tells at a hand-back which sites the person showed',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await bridge.ask({ kind: 'take-over' });

    // the person's own keys: the address bar, an address and Enter
    await ctx.run(
      'export DISPLAY=:99; setpriv --reuid=1003 --regid=1003 --clear-groups sh -c "xdotool key ctrl+l && xdotool type http://shed.example/other && xdotool key Return"',
    );

    await waitFor(async () => {
      const arrived = await ctx.readArrived();

      expect(arrived).toContain('8903 http://shed.example/other');
    });

    const back = await bridge.ask({ kind: 'hand-back' });

    expect(back).toMatchObject({
      kind: 'handed-back',
      origins: ['http://garden.example', 'http://shed.example'],
      tabs: [{ tab: 't1', origin: 'http://shed.example' }],
      hasRestarted: false,
      text: 'Tools',
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it shows the screen while an ask runs, and ends the ask once it is given up',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const slow = bridge.startAsk({
      kind: 'run',
      command: 'sleep 30',
      timeLimitMs: 40_000,
      maxOutputBytes: 100,
    });

    bridge.send({ kind: 'watch' });

    await waitFor(() => {
      const sent = Buffer.concat(bridge.screen).toString('latin1');

      expect(sent).toStartWith('RFB 003');
    });

    const hasReplied = bridge.messages.some((message) => message.kind === 'reply');

    bridge.send({ kind: 'give-up', id: slow });

    const next = await bridge.ask({ kind: 'read-file', path: 'none.txt', maxBytes: 10 });

    expect(hasReplied).toBe(false);
    expect(next).toMatchObject({ kind: 'stopped', reason: 'missing' });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it goes on with the screen of the connection that takes over and hands back',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    bridge.send({ kind: 'watch' });

    const taken = await bridge.ask({ kind: 'take-over' });

    await waitFor(() => {
      expect(Buffer.concat(bridge.screen).toString('latin1')).toBe('RFB 003.008\n');
    });

    // the screen server answers the viewer's version with the ways to sign in, of which it has one
    bridge.sendScreen(Buffer.from('RFB 003.008\n'));

    const back = await bridge.ask({ kind: 'hand-back' });

    await waitFor(() => {
      expect(Buffer.concat(bridge.screen).toString('latin1')).toBe('RFB 003.008\n\u{1}\u{1}');
    });

    expect([taken.kind, back.kind]).toStrictEqual(['done', 'handed-back']);
    expect(bridge.messages).not.toContainEqual({ kind: 'watch-ended' });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it goes on from a copy of the profile and the files once a move has ended it',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    await first.greet('nixie-one');
    await first.ask({ kind: 'open', url: 'http://garden.example/keep', withPicture: false });
    await first.ask({ kind: 'write-file', path: 'beds.txt', text: 'north' });

    const mover = ctx.openBridge();

    await mover.greet('move');

    const ended = await mover.ask({ kind: 'end' });

    // copied by root as soon as the reply is there, onto a disk that holds nothing else
    const left = await ctx.run(
      [
        'ps -eo user:20,args | grep -E "^(chrome|screen|terminal)"',
        'cp -r /home/computer /tmp/copy',
        'rm -rf /home/computer/profile /home/computer/files /home/computer/.nixie-disk-used',
        'cp -r /tmp/copy/profile /tmp/copy/files /home/computer/',
      ].join('; '),
    );

    const second = ctx.openBridge();

    const ready = await second.greet('nixie-one', 2);

    const page = await second.ask({
      kind: 'open',
      url: 'http://garden.example/other',
      withPicture: false,
    });

    const kept = await second.ask({
      kind: 'run',
      command: 'cat beds.txt && echo south >> beds.txt',
      timeLimitMs: 5000,
      maxOutputBytes: 100,
    });

    const arrived = await ctx.readArrived();

    expect([ended.kind, left, ready.isNewDisk]).toStrictEqual(['done', '', false]);
    expect(page).toMatchObject({ kind: 'page', page: { tab: 't2' } });
    expect(kept).toMatchObject({ kind: 'ran', exitCode: 0, stdout: { text: 'north' } });
    expect(arrived.at(-1)).toBe('8903 http://garden.example/other bed=north');
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it keeps the browser when its only tab closes',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await bridge.ask({ kind: 'take-over' });
    await bridge.ask({ kind: 'close', tab: 't1' });

    const reply = await bridge.ask({ kind: 'hand-back' });

    expect(reply).toMatchObject({ kind: 'handed-back', hasRestarted: false });
  },
);
