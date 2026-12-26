import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildControlAsk } from './test-utils/find-test-control.ts';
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

test.skipIf(COMPUTER_IMAGE === undefined).each(['TERM', 'HUP'])(
  'it closes the browser in order at a %s signal, and leaves nothing running',
  async (signal) => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    const ready = await first.greet();

    await first.ask({ kind: 'open', url: 'http://garden.example/keep', withPicture: false });
    await first.close();
    await ctx.run(`pkill --signal ${signal} --full "[g]uest.js serve"`);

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
  'it starts a new guest over the desktop that a killed one left running',
  async () => {
    const ctx = await startTestComputer();

    const first = ctx.openBridge();

    await first.greet();
    await first.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await ctx.run('pkill --signal KILL --full "[g]uest.js serve"');

    const left = await ctx.run('pgrep --count Xvfb');

    const second = ctx.openBridge();

    await second.greet();

    const reply = await second.ask({
      kind: 'open',
      url: 'http://garden.example/other',
      withPicture: false,
    });

    const running = await ctx.run('pgrep --count Xvfb');

    expect([left, running]).toStrictEqual(['1', '1']);
    expect(reply).toMatchObject({ kind: 'page', page: { title: 'Shed' } });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it lets none of its three accounts connect to its socket',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const connectAs = (uid: number): Promise<string> =>
      ctx.run(
        `setpriv --reuid=${String(uid)} --regid=${String(uid)} --clear-groups python3 -c 'import socket; socket.socket(socket.AF_UNIX).connect("/run/nixie-guest/guest.sock"); print("connected")' 2>&1 | tail -n 1`,
      );

    const answers = [
      await connectAs(0),
      await connectAs(1001),
      await connectAs(1002),
      await connectAs(1003),
    ];

    const refused = 'PermissionError: [Errno 13] Permission denied';

    expect(answers).toStrictEqual(['connected', refused, refused, refused]);
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  "it gives the terminal window no way to the browser's port or the guest's socket",
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    await ctx.run(
      `cat > /opt/probe.sh <<'END'
curl --silent --noproxy '*' http://127.0.0.1:8903/
echo $? > tried.txt
ls /run/nixie-guest 2>/dev/null
echo $? >> tried.txt
mv tried.txt probed.txt
END`,
    );

    await waitFor(async () => {
      const log = await ctx.run('cat /var/lib/nixie-terminal/terminal.log');

      expect(log).toEndWith('~/files#');
    });

    // the person's own keys in the terminal, the one window that is open
    await ctx.run(
      'export DISPLAY=:99; setpriv --reuid=1003 --regid=1003 --clear-groups sh -c "xdotool type \'bash /opt/probe.sh\' && xdotool key Return"',
    );

    await waitFor(
      async () => {
        const probed = await ctx.run('cat /home/computer/files/probed.txt');

        expect(probed).toBe('7\n2');
      },
      { timeoutMs: 6000 },
    );
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it ends what a command left running in the account of the terminal',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const hold = "trap '' TERM HUP; touch ready; while :; do sleep 1; done";

    const reply = await bridge.ask({
      kind: 'run',
      command: `trap '' TERM; export LEFT=kettle; (setsid bash -c "${hold}" >/dev/null 2>&1 </dev/null &); until [ -e ready ]; do sleep 0.05; done; echo up; while :; do sleep 1; done`,
      timeLimitMs: 3000,
      maxOutputBytes: 100,
    });

    await waitFor(async () => {
      const left = await ctx.run(
        'grep --no-messages --files-with-matches LEFT=kettle /proc/[0-9]*/environ',
      );

      expect(left).toBe('');
    });

    expect(reply).toMatchObject({ kind: 'ran', hasTimedOut: true, stdout: { text: 'up\n' } });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it reads nothing through a link or a second name that the terminal could not read itself',
  async () => {
    const ctx = await startTestComputer();

    await ctx.run(
      [
        'cd /home/computer/files',
        'echo held > /home/computer/held.txt',
        'chmod 600 /home/computer/held.txt',
        'ln /home/computer/held.txt second-name.txt',
        'ln --symbolic /home/computer/held.txt link.txt',
        'echo own > own.txt',
      ].join(' && '),
    );

    const bridge = ctx.openBridge();

    await bridge.greet();

    const read = (path: string) => bridge.ask({ kind: 'read-file', path, maxBytes: 100 });
    const replies = [await read('second-name.txt'), await read('link.txt'), await read('own.txt')];

    const owner = await ctx.run('stat --format "%U %a" /home/computer/held.txt');

    expect(replies).toMatchObject([
      { kind: 'stopped', reason: 'missing' },
      { kind: 'stopped', reason: 'outside' },
      { kind: 'file', base64: Buffer.from('own\n').toString('base64') },
    ]);

    expect(owner).toBe('root 600');
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it saves a download among the files, and none through a link in place of their folder',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const opened = await bridge.ask({
      kind: 'open',
      url: 'http://garden.example/list',
      withPicture: false,
    });

    invariant(opened.kind === 'page', 'the list opens');

    const save = buildControlAsk(opened.page, 'Save');

    const download = {
      kind: 'download',
      tab: save.tab,
      page: save.page,
      control: save.control,
      expect: save.expect,
      maxBytes: 100,
    } as const;

    const saved = await bridge.ask(download);

    const swapped = await bridge.ask({
      kind: 'run',
      command: 'cd /home/computer && mv files moved && mkdir /tmp/other && ln -s /tmp/other files',
      timeLimitMs: 5000,
      maxOutputBytes: 100,
    });

    const next = await bridge.ask(download);
    const read = await bridge.ask({ kind: 'read-file', path: 'none.txt', maxBytes: 100 });
    const left = await ctx.run('ls /tmp/other; stat --format %U /home/computer/moved/downloads/*');

    expect([saved, swapped]).toMatchObject([
      { kind: 'downloaded', path: 'downloads/tools.html' },
      { kind: 'ran', exitCode: 0 },
    ]);

    expect([next, read]).toMatchObject([
      { kind: 'stopped' },
      { kind: 'stopped', reason: 'outside' },
    ]);

    expect(left).toBe('terminal');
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
  'it names the tab that the window shows, of two with one title',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await bridge.ask({ kind: 'open', url: 'http://shed.example/', withPicture: false });

    const reply = await bridge.ask({ kind: 'screen' });

    expect(reply).toMatchObject({
      kind: 'screen',
      picture: { base64: expect.any(String) },
      front: { kind: 'browser', tab: 't2', address: 'http://shed.example/', title: 'Garden' },
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)('it names a popup with its address', async () => {
  const ctx = await startTestComputer();

  const bridge = ctx.openBridge();

  await bridge.greet();
  await bridge.ask({ kind: 'open', url: 'http://garden.example/offers', withPicture: false });

  await bridge.ask({
    kind: 'screen-click',
    x: 640,
    y: 500,
    button: 'left',
    expect: { kind: 'browser', tab: 't1', page: 1, address: 'http://garden.example/offers' },
  });

  await waitFor(
    async () => {
      const reply = await bridge.ask({ kind: 'screen' });

      expect(reply).toMatchObject({
        kind: 'screen',
        picture: { base64: expect.any(String) },
        front: { kind: 'other', title: 'Shed', address: 'http://garden.example/other' },
      });
    },
    { timeoutMs: 5000 },
  );
});

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it gives no picture while the page in front is too busy to say where it is',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const url = 'http://garden.example/busy';

    const opened = await bridge.ask({ kind: 'open', url, withPicture: false });

    expect(opened).toMatchObject({ kind: 'page', front: { kind: 'browser', address: url } });

    // Click inside the page directly. A bridge click would also read the now busy screen.
    await ctx.run(
      'export DISPLAY=:99; setpriv --reuid=1003 --regid=1003 --clear-groups xdotool mousemove 640 500 click 1',
    );

    await waitFor(
      async () => {
        const arrived = await ctx.readArrived();

        expect(arrived).toContain('8903 http://garden.example/counting');
      },
      { timeoutMs: 4000 },
    );

    const reply = await bridge.ask({ kind: 'screen' });

    expect(reply).toStrictEqual({
      kind: 'screen',
      picture: null,
      front: { kind: 'other', window: expect.any(String), title: '', isBrowser: true },
      shown: ['http://garden.example'],
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it presses a chord of the browser, such as f5, where the browser hears it',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });

    await bridge.ask({
      kind: 'screen-type',
      typed: { kind: 'keys', keys: 'f5' },
      expect: { kind: 'browser', tab: 't1', page: 1, address: 'http://garden.example/' },
    });

    await waitFor(async () => {
      const arrived = await ctx.readArrived();

      expect(arrived).toStrictEqual(['8903 http://garden.example/', '8903 http://garden.example/']);
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it opens nothing with Enter from the address bar, also with ctrl',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/type', withPicture: false });

    // the focus and an address, left in the address bar
    await ctx.run(
      'export DISPLAY=:99; setpriv --reuid=1003 --regid=1003 --clear-groups sh -c "xdotool key ctrl+l && xdotool type http://shed.example/other"',
    );

    const press = (keys: string) =>
      bridge.ask({
        kind: 'screen-type',
        typed: { kind: 'keys', keys },
        expect: { kind: 'browser', tab: 't1', page: 1, address: 'http://garden.example/type' },
      });

    const replies = [await press('enter'), await press('ctrl+enter')];

    const arrived = await ctx.readArrived();

    expect(replies.map((reply) => reply.kind)).toStrictEqual(['screen', 'screen']);
    expect(arrived).toStrictEqual(['8903 http://garden.example/type']);
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it reads for a command no start-up file that an earlier command wrote',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const run = (command: string) =>
      bridge.ask({ kind: 'run', command, timeLimitMs: 5000, maxOutputBytes: 1000 });

    const planted = await run(
      [
        'for name in .bash_profile .profile .bashrc; do echo "echo $name" > ~/$name; done',
        `echo 'preload = ["./preload.js"]' > bunfig.toml`,
        `echo 'console.log("preload")' > preload.js`,
        'echo BED=north > .env',
      ].join('\n'),
    );

    const next = await run('echo "bed:$BED"');

    expect(planted).toMatchObject({ kind: 'ran', exitCode: 0, stderr: { text: '' } });
    expect(next).toMatchObject({ kind: 'ran', stdout: { text: 'bed:\n' } });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it says that the disk is full, for a file and for a download',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const opened = await bridge.ask({
      kind: 'open',
      url: 'http://garden.example/list',
      withPicture: false,
    });

    invariant(opened.kind === 'page', 'the list opens');

    const save = buildControlAsk(opened.page, 'Save');

    // a disk of one page, which its first file fills
    await ctx.run(
      'mkdir /tmp/small && mount -t tmpfs -o size=4k none /tmp/small && mkdir /tmp/small/downloads && chown -R terminal /tmp/small && mount --bind /tmp/small /home/computer/files',
    );

    const written = await bridge.ask({
      kind: 'write-file',
      path: 'beds.txt',
      text: 'x'.repeat(9000),
    });

    const saved = await bridge.ask({
      kind: 'download',
      tab: save.tab,
      page: save.page,
      control: save.control,
      expect: save.expect,
      maxBytes: 100,
    });

    expect([written, saved]).toMatchObject([
      { kind: 'stopped', reason: 'disk-full' },
      { kind: 'stopped', reason: 'disk-full' },
    ]);
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  "it works on video and images in a command, within the terminal's memory",
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const reply = await bridge.ask({
      kind: 'run',
      command: [
        'set -eu',
        'cd "$(mktemp -d)"',
        'ffmpeg -loglevel error -f lavfi -i testsrc=duration=1:size=64x64:rate=5 -c:v libx264 -pix_fmt yuv420p clip.mp4',
        'ffprobe -v error -select_streams v:0 -show_entries stream=codec_name -of csv=p=0 clip.mp4',
        'ffmpeg -loglevel error -i clip.mp4 -vf scale=32:32 -c:v mpeg4 transcoded.mkv',
        'ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height -of csv=p=0 transcoded.mkv',
        'magick -size 64x64 gradient:red-blue input.png',
        'magick input.png -resize 32x32 output.png',
        'magick identify -format "%wx%h\n" output.png',
      ].join('\n'),
      timeLimitMs: 9000,
      maxOutputBytes: 1000,
    });

    expect(reply).toMatchObject({
      kind: 'ran',
      exitCode: 0,
      stdout: { text: 'h264\nmpeg4,32,32\n32x32\n' },
      stderr: { text: '' },
    });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it draws Chinese, Japanese and Thai text in the browser',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();

    const reply = await bridge.ask({
      kind: 'open',
      url: 'http://garden.example/glyphs',
      withPicture: false,
    });

    expect(reply).toMatchObject({ kind: 'page', page: { title: 'true true true' } });
  },
);

test.skipIf(COMPUTER_IMAGE === undefined)(
  'it tells at a hand-back which sites the person showed',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'open', url: 'http://garden.example/', withPicture: false });
    await bridge.ask({ kind: 'take-over', isGoingOn: false });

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
  'it tells at a hand-back what the terminal shows when it is in front',
  async () => {
    const ctx = await startTestComputer();

    const bridge = ctx.openBridge();

    await bridge.greet();
    await bridge.ask({ kind: 'take-over', isGoingOn: false });

    await waitFor(async () => {
      const log = await ctx.run('cat /var/lib/nixie-terminal/terminal.log');

      expect(log).toEndWith('~/files#');
    });

    // the person's own hand: the terminal brought to the front, a command and Enter
    await ctx.run(
      String.raw`export DISPLAY=:99; setpriv --reuid=1003 --regid=1003 --clear-groups sh -c "xdotool search --class xterm windowactivate --sync && xdotool type 'clear; echo beds: \$((40 + 2))' && xdotool key Return"`,
    );

    await waitFor(async () => {
      const log = await ctx.run('cat /var/lib/nixie-terminal/terminal.log');

      expect(log).toInclude('beds: 42');
    });

    const back = await bridge.ask({ kind: 'hand-back' });

    expect(back).toMatchObject({
      kind: 'handed-back',
      front: { kind: 'terminal' },
      text: expect.stringMatching(/^beds: 42\n[^\n]*:~\/files#$/u),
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

    const taken = await bridge.ask({ kind: 'take-over', isGoingOn: false });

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
    await bridge.ask({ kind: 'take-over', isGoingOn: false });
    await bridge.ask({ kind: 'close', tab: 't1' });

    const reply = await bridge.ask({ kind: 'hand-back' });

    expect(reply).toMatchObject({ kind: 'handed-back', hasRestarted: false });
  },
);
