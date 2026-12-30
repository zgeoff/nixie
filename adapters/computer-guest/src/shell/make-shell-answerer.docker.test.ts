import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import { $ } from 'bun';
import { OWN_ACCOUNT } from '../test-utils/own-account.ts';
import { makeShellAnswerer } from './make-shell-answerer.ts';
import { startProxySocket } from './start-proxy-socket.ts';

async function setupTest() {
  const made = await mkdtemp(join(tmpdir(), 'shell-'));
  const base = await realpath(made);

  onTestFinished(() => rm(base, { recursive: true, force: true }));

  const root = join(base, 'files');

  await mkdir(root);

  const arrived: string[] = [];

  // stands in for the proxy, which gets the whole address of each request
  const proxy = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      arrived.push(request.url);

      return new Response('from the proxy');
    },
  });

  onTestFinished(() => proxy.stop(true));

  const socketPath = join(base, 'proxy.sock');

  const socket = await startProxySocket({ path: socketPath, port: proxy.port ?? 0, gid: null });

  onTestFinished(() => {
    socket.close();
  });

  const options = {
    root,
    baseEnv: { PATH: process.env['PATH'] ?? '', HOME: base },
    account: OWN_ACCOUNT,
    bridge: { script: join(import.meta.dir, 'bridge-main.ts'), socketPath },
    clock: systemClock,
  };

  const answerer = makeShellAnswerer(options);

  return {
    root,

    // the same files folder, on a disk of 16 KiB that each write mounts for itself
    onFullDisk: makeShellAnswerer({
      ...options,
      account: {
        wrap: (argv) => [
          'unshare',
          '--user',
          '--map-root-user',
          '--mount',
          'sh',
          '-c',
          `mount -t tmpfs -o size=16k none '${root}' && exec "$@"`,
          'sh',
          ...argv,
        ],
      },
    }),
    arrived,
    proxyPort: proxy.port ?? 0,

    // Writes hold.sh, which a command starts and leaves. It ignores each request to end, and holds a
    // pipe open that reads to its end only once every process of the script is gone.
    startLeftover: async () => {
      await writeFile(
        join(root, 'hold.sh'),
        "trap '' TERM HUP INT\nexec 3>pipe\necho up >&3\ntouch ready\nwhile :; do sleep 1; done\n",
      );

      await $`mkfifo ${join(root, 'pipe')}`;

      const reader = Bun.spawn(['cat', join(root, 'pipe')], { stdout: 'pipe' });

      onTestFinished(() => {
        reader.kill();
      });

      return { readUntilEnded: () => new Response(reader.stdout).text() };
    },
    run: (command: string, limits: Partial<{ timeLimitMs: number; maxOutputBytes: number }> = {}) =>
      answerer.answer(
        { kind: 'run', command, timeLimitMs: 10_000, maxOutputBytes: 1000, ...limits },
        new AbortController().signal,
      ),
    runUntil: (command: string, signal: AbortSignal) =>
      answerer.answer({ kind: 'run', command, timeLimitMs: 10_000, maxOutputBytes: 1000 }, signal),
  };
}

test('it runs a command in the files folder', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run('pwd');

  expect(reply).toStrictEqual({
    kind: 'ran',
    exitCode: 0,
    hasTimedOut: false,
    stdout: { text: `${ctx.root}\n`, isCut: false },
    stderr: { text: '', isCut: false },
    seconds: expect.any(Number),
  });
});

test('it reads no start-up file that an earlier command wrote', async () => {
  const ctx = await setupTest();

  const planted = await ctx.run(
    [
      'for name in .bash_profile .bash_login .profile .bashrc .bash_env; do echo "echo $name >> $PWD/read.txt" > ~/$name; done',
      'echo BASH_ENV=~/.bash_env > .env',
      `echo 'preload = ["./preload.js"]' > bunfig.toml`,
      'cp bunfig.toml ~/.bunfig.toml',
      `echo 'require("node:fs").appendFileSync("read.txt", "preload\\n")' > preload.js`,
      'cp preload.js ~/',
    ].join('\n'),
  );

  const next = await ctx.run('cat read.txt; echo "env:$BASH_ENV"');

  expect(planted).toMatchObject({ exitCode: 0, stderr: { text: '' } });
  expect(next).toMatchObject({ stdout: { text: 'env:\n' } });
});

test('it says that the disk is full, for a file and for a download', async () => {
  const ctx = await setupTest();

  const text = 'x'.repeat(100_000);

  const written = await ctx.onFullDisk.answer(
    { kind: 'write-file', path: 'beds.txt', text },
    new AbortController().signal,
  );

  const saved = await ctx.onFullDisk.writeDownload('list.txt', Buffer.from(text));

  expect(written).toStrictEqual({ kind: 'stopped', reason: 'disk-full', mayHaveActed: true });
  expect(saved).toStrictEqual({ kind: 'failed', reason: 'disk-full' });
});

test('it reports a non-zero exit code and the stderr of the command', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run('echo oops >&2; exit 3');

  expect(reply).toMatchObject({ exitCode: 3, stderr: { text: 'oops\n' } });
});

test('it ends a command at its time limit and reports no exit code', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run('echo begun; sleep 30', { timeLimitMs: 1000 });

  expect(reply).toMatchObject({ exitCode: null, hasTimedOut: true, stdout: { text: 'begun\n' } });
});

test('it ends a command once nobody waits for it', async () => {
  const ctx = await setupTest();
  const reply = await ctx.runUntil('sleep 30', AbortSignal.timeout(300));

  expect(reply).toMatchObject({ kind: 'ran', exitCode: null, hasTimedOut: false });
});

test('it cuts an output at the size that nixie takes', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run('printf 123456789', { maxOutputBytes: 4 });

  expect(reply).toMatchObject({ exitCode: 0, stdout: { text: '1234', isCut: true } });
});

test('it sends a request of a command through the proxy', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run('curl --silent http://seeds.example/list?bed=north');

  expect(reply).toMatchObject({ stdout: { text: 'from the proxy' } });
  expect(ctx.arrived).toStrictEqual(['http://seeds.example/list?bed=north']);
});

test('it gives a command no route to a port of the guest, such as the tunnel of the browser', async () => {
  const ctx = await setupTest();

  const reply = await ctx.run(
    `curl --silent --noproxy '*' http://127.0.0.1:${String(ctx.proxyPort)}/; echo $?`,
  );

  expect(reply).toMatchObject({ stdout: { text: '7\n' } });
  expect(ctx.arrived).toStrictEqual([]);
});

test('it gives a command no route out except the proxy', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run("ip -o link | grep -vc ' lo:'; ip route | wc -l");

  expect(reply).toMatchObject({ stdout: { text: '0\n0\n' } });
});

test('it lets no command take its own /proc away and see the processes under it', async () => {
  const ctx = await setupTest();

  const reply = await ctx.run(
    'umount --lazy /proc 2>/dev/null; echo $?; mount --bind / /mnt 2>/dev/null; echo $?; ps -e | wc -l',
  );

  expect(reply).toMatchObject({ stdout: { text: expect.stringMatching(/^32\n32\n\d\n$/u) } });
});

test.each([
  { way: 'in a session of its own', start: '(setsid bash hold.sh &)' },
  { way: 'under another name', start: '(exec -a "[kworker/0:1]" bash hold.sh &)' },
  {
    way: 'in process and mount namespaces of its own',
    start: '(unshare --pid --fork --mount bash hold.sh &)',
  },
  {
    way: 'after it covered its own /proc',
    start: 'mount -t tmpfs none /proc && (setsid bash hold.sh &)',
  },
])('it ends what a command left running $way', async (row) => {
  const ctx = await setupTest();
  const left = await ctx.startLeftover();

  const reply = await ctx.run(
    `{ ${row.start} } >/dev/null 2>&1 </dev/null; until [ -e ready ]; do sleep 0.05; done`,
  );

  const written = await left.readUntilEnded();

  expect(reply).toMatchObject({ exitCode: 0 });
  expect(written).toBe('up\n');
});

test('it ends at the time limit what a command left running, though both ignore a request to end', async () => {
  const ctx = await setupTest();
  const left = await ctx.startLeftover();

  const reply = await ctx.run(
    "trap '' TERM HUP; (setsid bash hold.sh >/dev/null 2>&1 </dev/null &); while :; do sleep 1; done",
    { timeLimitMs: 2000 },
  );

  const written = await left.readUntilEnded();

  expect(reply).toMatchObject({ exitCode: null, hasTimedOut: true });
  expect(written).toBe('up\n');
});

test('it shows a command only its own processes', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run(`ls /proc | grep -c '^${String(process.pid)}$'; ps -e | wc -l`);

  expect(reply).toMatchObject({ stdout: { text: expect.stringMatching(/^0\n\d\n$/u) } });
});
