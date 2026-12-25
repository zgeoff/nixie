import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import { makeShellAnswerer } from './make-shell-answerer.ts';
import { startProxySocket } from './start-proxy-socket.ts';
import { OWN_ACCOUNT } from './terminal-account.ts';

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

  const answerer = makeShellAnswerer({
    root,
    baseEnv: { PATH: process.env['PATH'] ?? '', HOME: base },
    account: OWN_ACCOUNT,
    bridge: { script: join(import.meta.dir, 'bridge-main.ts'), socketPath },
    clock: systemClock,
  });

  return {
    root,
    arrived,
    proxyPort: proxy.port ?? 0,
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

test('it shows a command only its own processes', async () => {
  const ctx = await setupTest();
  const reply = await ctx.run(`ls /proc | grep -c '^${String(process.pid)}$'; ps -e | wc -l`);

  expect(reply).toMatchObject({ stdout: { text: expect.stringMatching(/^0\n\d\n$/u) } });
});
