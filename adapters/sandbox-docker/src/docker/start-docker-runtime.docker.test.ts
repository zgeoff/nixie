import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import {
  GUEST_PROXY_PORT,
  GUEST_TOOL_PORT,
  GUEST_TUNNEL_PORT,
  HostSilentError,
} from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { TEST_IMAGE } from '../test-utils/constants.ts';
import { setupTestRuntime } from '../test-utils/setup-test-runtime.ts';
import { startDockerRuntime } from './start-docker-runtime.ts';
import type { ServeAnswer } from './start-docker-runtime.ts';

async function setupTest(serve?: ServeAnswer) {
  const docker = await setupTestRuntime(undefined, serve);

  const decoder = new TextDecoder();

  const spec: RuntimeSpec = {
    image: TEST_IMAGE,
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    network: 'none',
  };

  // What the guest gets from a POST to the URL: the body, or the error's code.
  const readFrom = async (guest: Guest, url: string) => {
    const result = await guest.exec({
      argv: [
        'bun',
        '-e',
        `await fetch('${url}', { method: 'POST', body: 'peas' }).then(async (r) => console.log(await r.text()), (e) => console.log(e.code))`,
      ],
    });

    return decoder.decode(result.stdout.bytes).trim();
  };

  // The key each answer of the service's kinds was called with, in order.
  const answered: (string | null)[] = [];

  const answerWithKey = async (key: string | null, request: Request) => {
    answered.push(key);

    return new Response(`${String(key)} ${await request.text()}`);
  };

  const kit = defineFeature<object>()({
    name: 'bench',
    subjects: {},
    migrations: [],
    uses: {
      desk: sandboxes.persistent({
        name: 'desk',
        ...spec,
        answer: answerWithKey,
        carryOver: null,
      }),
      run: sandboxes.disposable({ name: 'run', ...spec, answer: answerWithKey }),
    },
  });

  await startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [
      sandboxes.create({
        runtime: docker.runtime,
        onFailure: () => {},
      }),
    ],
  });

  return {
    spec,
    runtime: docker.runtime,
    runText: async (guest: Guest, argv: readonly string[]) => {
      const result = await guest.exec({ argv });

      return {
        code: result.code,
        stdout: decoder.decode(result.stdout.bytes).trim(),
        stderr: decoder.decode(result.stderr.bytes).trim(),
      };
    },

    // whether a live process runs sleep 301, the child that a stop must reach
    findChildScript: String.raw`for p in /proc/[0-9]*; do [ "$(tr "\0" " " < $p/cmdline 2>/dev/null)" = "sleep 301 " ] && [ "$(cut -d" " -f3 $p/stat)" != Z ] && exit 0; done; exit 1`,

    listProcesses: (id: string) =>
      Bun.spawnSync(['docker', 'top', `nixie-sandboxes-${id}`]).stdout.toString(),

    // The container's own state, or null once Docker holds none.
    readContainerState: (id: string) => {
      const asked = Bun.spawnSync([
        'docker',
        'inspect',
        '--format',
        '{{.State.Status}}',
        `nixie-sandboxes-${id}`,
      ]);

      return asked.exitCode === 0 ? asked.stdout.toString().trim() : null;
    },
    desk: kit.uses.desk,
    run: kit.uses.run,
    answered,
    create: (answer: AnswerGuest | null) =>
      docker.runtime.create(crypto.randomUUID(), spec, answer),
    readFrom,
    readAnswer: (guest: Guest) =>
      readFrom(guest, `http://127.0.0.1:${String(GUEST_TOOL_PORT)}/turn`),

    // A server on every address of this machine that answers with the text. Returns its port.
    serveText: (text: string) => {
      const server = Bun.serve({ hostname: '0.0.0.0', port: 0, fetch: () => new Response(text) });

      onTestFinished(() => server.stop(true));

      return server.port ?? 0;
    },

    // A server on every address of the host, as a test server or a host service would listen.
    serveOnHost: () => {
      const server = Bun.serve({ hostname: '0.0.0.0', port: 0, fetch: () => new Response('host') });

      onTestFinished(() => server.stop(true));

      const address = Object.values(networkInterfaces())
        .flat()
        .find((entry) => entry?.family === 'IPv4' && !entry.internal);

      return { port: String(server.port), address: address?.address ?? '' };
    },
  };
}

test('it answers each guest with its own sandbox’s answer', async () => {
  const ctx = await setupTest();

  const garden = await ctx.create(
    async (request) =>
      new Response(`garden ${new URL(request.url).pathname} ${await request.text()}`),
  );

  const orchard = await ctx.create(
    async (request) => new Response(`orchard ${await request.text()}`),
  );

  const answers = await Promise.all([ctx.readAnswer(garden), ctx.readAnswer(orchard)]);

  expect(answers).toStrictEqual(['garden /turn peas', 'orchard peas']);
});

test('it leaves nothing listening on the guest’s port for a sandbox with no answer', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);
  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('ECONNREFUSED');
});

test('it gives the guest no way to reach the host or a server on it', async () => {
  const ctx = await setupTest();

  const host = ctx.serveOnHost();

  const guest = await ctx.create(() => Promise.resolve(new Response('answer')));

  const reached = await Promise.all([
    ctx.readFrom(guest, `http://127.0.0.1:${host.port}/`),
    ctx.readFrom(guest, `http://${host.address}:${host.port}/`),
  ]);

  expect(reached).toStrictEqual(['ECONNREFUSED', 'ENETUNREACH']);
});

test('it closes the guest’s port while the sandbox sleeps', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const guest = await ctx.runtime.create(id, ctx.spec, () =>
    Promise.resolve(new Response('awake')),
  );

  await ctx.runtime.sleep(id);
  await Bun.spawn(['docker', 'unpause', `nixie-sandboxes-${id}`]).exited;

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('ECONNREFUSED');
});

test('it takes a second sleep while the first still closes the port, and wakes the sandbox after both', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  await ctx.runtime.create(id, ctx.spec, () => Promise.resolve(new Response('first')));
  await Promise.all([ctx.runtime.sleep(id), ctx.runtime.sleep(id)]);

  const guest = await ctx.runtime.open(id, ctx.spec, () => Promise.resolve(new Response('awake')));

  invariant(guest !== null, 'the slept sandbox is still there');

  const read = await ctx.readAnswer(guest);

  expect(read).toBe('awake');
});

test('it answers the guest again once a slept sandbox opens', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  await ctx.runtime.create(id, ctx.spec, () => Promise.resolve(new Response('first')));
  await ctx.runtime.sleep(id);

  const guest = await ctx.runtime.open(id, ctx.spec, () => Promise.resolve(new Response('again')));

  invariant(guest !== null, 'the slept sandbox is still there');

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('again');
});

test('it answers the guest of each key of a persistent kind with that key', async () => {
  const ctx = await setupTest();
  const garden = await ctx.desk.open('garden');
  const orchard = await ctx.desk.open('orchard');
  const gardenAnswer = await ctx.readAnswer(garden);
  const orchardAnswer = await ctx.readAnswer(orchard);

  expect({ answers: [gardenAnswer, orchardAnswer], answered: ctx.answered }).toStrictEqual({
    answers: ['garden peas', 'orchard peas'],
    answered: ['garden', 'orchard'],
  });
});

test('it answers the guest of a disposable kind with no key', async () => {
  const ctx = await setupTest();
  const box = await ctx.run.open();
  const answer = await ctx.readAnswer(box);

  expect({ answer, answered: ctx.answered }).toStrictEqual({
    answer: 'null peas',
    answered: [null],
  });
});

test('it runs a command as nobody, with only a loopback interface and a read-only root', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);

  const result = await ctx.runText(guest, [
    'sh',
    '-c',
    'id -u; ls /sys/class/net; touch /etc/garden 2>/dev/null || echo read-only',
  ]);

  expect(result).toStrictEqual({ code: 0, stdout: '65534\nlo\nread-only', stderr: '' });
});

test('it copies a file in, and back out after the guest changed it', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);

  await guest.copyIn([{ path: '/tmp/work/seeds.txt', content: new TextEncoder().encode('peas') }]);
  await guest.exec({ argv: ['sh', '-c', 'echo " and beans" >> /tmp/work/seeds.txt'] });

  const [copied] = await guest.copyOut(['/tmp/work/seeds.txt']);

  expect(new TextDecoder().decode(copied?.content)).toBe('peas and beans\n');
});

test('it lists every file under a directory, relative to it, within the depth bound', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);

  await guest.exec({
    argv: [
      'sh',
      '-c',
      'mkdir -p /tmp/out/charts/deep && touch /tmp/out/a.csv /tmp/out/charts/b.png /tmp/out/charts/deep/c.txt',
    ],
  });

  const [all, shallow, missing] = await Promise.all([
    guest.readFilePaths('/tmp/out'),
    guest.readFilePaths('/tmp/out', { maxDepth: 2 }),
    guest.readFilePaths('/tmp/none'),
  ]);

  expect({ all: all.toSorted(), shallow: shallow.toSorted(), missing }).toStrictEqual({
    all: ['a.csv', 'charts/b.png', 'charts/deep/c.txt'],
    shallow: ['a.csv', 'charts/b.png'],
    missing: [],
  });
});

test('it refuses to copy out a guest path that climbs', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);

  await expect(guest.copyOut(['/tmp/../etc/passwd'])).rejects.toThrow(/must not climb/u);
});

test('it carries framed messages both ways on a spawn stream', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);
  const stream = await guest.spawn({ argv: ['cat'], maxMessageBytes: 64 });

  await stream.send(new TextEncoder().encode('seed'));

  const first = await stream.messages[Symbol.asyncIterator]().next();

  await stream.stop();

  const firstText =
    first.value instanceof Uint8Array ? new TextDecoder().decode(first.value) : null;

  expect(firstText).toBe('seed');
});

test('it stops a spawned process and every child in its group', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);

  const stream = await guest.spawn({
    argv: ['sh', '-c', 'sleep 301 & wait'],
    maxMessageBytes: 64,
  });

  await guest.exec({ argv: ['sh', '-c', `until ${ctx.findChildScript}; do sleep 0.05; done`] });

  const exit = await stream.stop();

  expect({ code: exit.code, signal: exit.signal }).toStrictEqual({ code: null, signal: 'SIGTERM' });

  // findChildScript exits 1 once no process runs the child
  await waitFor(async () => {
    const found = await ctx.runText(guest, ['sh', '-c', ctx.findChildScript]);

    expect(found.code).toBe(1);
  });
});

test('it gives a sandbox with public network its forwards and nothing else, by name or by address', async () => {
  const ctx = await setupTest();

  const proxyPort = ctx.serveText('proxy');

  const guest = await ctx.runtime.create(
    crypto.randomUUID(),
    { ...ctx.spec, network: 'public' },
    null,
    [
      { guestPort: GUEST_PROXY_PORT, hostPort: proxyPort },
      { guestPort: GUEST_TUNNEL_PORT, hostPort: ctx.serveText('tunnel') },
    ],
  );

  // each address of this machine too, where the proxy's own server listens for this test
  const hostURLs = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => `http://${address.address}:${String(proxyPort)}/`);

  const targets = [
    'https://example.com/',
    'https://1.1.1.1/',
    'https://[2606:4700:4700::1111]/',
    ...hostURLs,
  ];

  const direct = await ctx.runText(guest, [
    'bun',
    '-e',
    `import { connect } from 'node:net';
     const tries = await Promise.all(${JSON.stringify(targets)}.map((url) => new Promise((resolve) => {
       const at = new URL(url);
       const socket = connect({ host: at.hostname.replace(/[[\\]]/g, ''), port: Number(at.port) || (at.protocol === 'https:' ? 443 : 80) });
       socket.once('connect', () => resolve('connected'));
       socket.once('error', () => resolve('failed'));
       setTimeout(() => resolve('silent'), 3000);
     })));
     console.log(tries.join(' '));
     process.exit(0);`,
  ]);

  const forwarded = await Promise.all(
    [GUEST_PROXY_PORT, GUEST_TUNNEL_PORT].map((port) =>
      ctx.readFrom(guest, `http://127.0.0.1:${String(port)}/`),
    ),
  );

  expect({ direct: direct.stdout, forwarded }).toStrictEqual({
    direct: targets.map(() => 'failed').join(' '),
    forwarded: ['proxy', 'tunnel'],
  });
});

test('it streams a long answer to the guest in order', async () => {
  const ctx = await setupTest();

  const lines = Array.from({ length: 2000 }, (_, index) => `data: line ${String(index)}\n\n`).join(
    '',
  );

  const guest = await ctx.create(() =>
    Promise.resolve(new Response(lines, { headers: { 'content-type': 'text/event-stream' } })),
  );

  const result = await ctx.runText(guest, [
    'bun',
    '-e',
    `const r = await fetch('http://127.0.0.1:${String(GUEST_TOOL_PORT)}/stream'); const t = await r.text(); console.log(t.length, t.endsWith('data: line 1999\\n\\n'))`,
  ]);

  expect(result.stdout).toBe(`${String(lines.length)} true`);
});

test("it streams an answer that goes quiet for longer than the server's default idle limit", async () => {
  // Bun's own default is 10 s, and it cuts a quiet connection only on a tick every 4 s, so this
  // default cuts one after 4 s, unless the runtime sets its own limit
  const ctx = await setupTest((options) => Bun.serve({ idleTimeout: 1, ...options }));

  const guest = await ctx.create(() => {
    const body = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        controller.enqueue(new TextEncoder().encode('sow '));

        // the silence itself is the case under test, so it runs on the real clock
        await systemClock.sleep(4500);

        controller.enqueue(new TextEncoder().encode('slowly'));
        controller.close();
      },
    });

    return Promise.resolve(new Response(body));
  });

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('sow slowly');
});

test('it cuts the request of a guest whose sandbox dies', async () => {
  const ctx = await setupTest();

  const asked: AbortSignal[] = [];
  const id = crypto.randomUUID();

  const guest = await ctx.runtime.create(id, ctx.spec, (request) => {
    asked.push(request.signal);

    return new Promise(() => {});
  });

  await guest.spawn({
    argv: ['bun', '-e', `await fetch('http://127.0.0.1:${String(GUEST_TOOL_PORT)}/')`],
    maxMessageBytes: 64,
  });

  await waitFor(() => {
    expect(asked).toHaveLength(1);
  });

  await Bun.spawn(['docker', 'kill', `nixie-sandboxes-${id}`], { stdout: 'ignore' }).exited;

  await waitFor(() => {
    expect(asked.map((signal) => signal.aborted)).toStrictEqual([true]);
  });
});

test('it counts a memory kill when a guest process passes the memory limit', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);
  const before = await guest.readMemoryKills();

  await guest.exec({
    argv: [
      'bun',
      '-e',
      'const kept = []; while (true) kept.push(new Uint8Array(16 * 1024 * 1024).fill(1));',
    ],
  });

  const after = await guest.readMemoryKills();

  expect({ before, after }).toStrictEqual({
    before: { kind: 'count', kills: 0 },
    after: { kind: 'count', kills: 1 },
  });
});

test('it ends every process when destroyed, and takes a destroy at once or later as no error', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const guest = await ctx.runtime.create(id, ctx.spec, null);
  const stream = await guest.spawn({ argv: ['sleep', '300'], maxMessageBytes: 64 });

  await Promise.all([ctx.runtime.destroy(id), ctx.runtime.destroy(id)]);
  await ctx.runtime.destroy(id);

  const exit = await stream.exit;

  expect(exit.code).not.toBe(0);
});

test('it destroys a sandbox whose open never settles, and ends that open', async () => {
  // a relay that runs and never listens keeps the open waiting for good
  const runtime = startDockerRuntime({
    dockerPath: 'docker',
    relayScript: 'setInterval(() => {}, 1000);',
  });

  const ctx = await setupTest();

  const id = crypto.randomUUID();

  await ctx.runtime.create(id, ctx.spec, null);
  await ctx.runtime.sleep(id);

  const opening = Promise.allSettled([runtime.open(id, ctx.spec, () => new Promise(() => {}))]);

  // The relay runs, so the open waits for it to listen.
  await waitFor(() => {
    expect(ctx.listProcesses(id)).toContain('.nixie-relay.js');
  });

  await runtime.destroy(id);

  const [opened] = await opening;

  expect({ opened: opened.status, state: ctx.readContainerState(id) }).toStrictEqual({
    opened: 'rejected',
    state: null,
  });
});

test('it answers a ping, and says the host is silent when no daemon listens', async () => {
  const ctx = await setupTest();

  const folder = mkdtempSync(join(tmpdir(), 'nixie-docker-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true });
  });

  // the docker CLI, pointed at a socket where nothing listens
  const cliPath = join(folder, 'docker');

  writeFileSync(cliPath, `#!/bin/sh\nexec docker --host unix://${folder}/none.sock "$@"\n`, {
    mode: 0o755,
  });

  const silent = startDockerRuntime({ dockerPath: cliPath, relayScript: '' });

  const signal = new AbortController().signal;

  const settled = await Promise.allSettled([
    ctx.runtime.ping(signal),
    silent.ping(signal),
    silent.takeImage(TEST_IMAGE, signal),
    silent.open(crypto.randomUUID(), ctx.spec, null),
    silent.destroy(crypto.randomUUID()),
  ]);

  expect(
    settled.map((call) =>
      call.status === 'rejected' ? call.reason instanceof HostSilentError : 'answered',
    ),
  ).toStrictEqual(['answered', true, true, true, true]);
});

test('it leaves no container for a create that a destroy cut in on', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();
  const creating = Promise.allSettled([ctx.runtime.create(id, ctx.spec, null)]);

  await ctx.runtime.destroy(id);

  const [created] = await creating;

  expect({ created: created.status, state: ctx.readContainerState(id) }).toStrictEqual({
    created: 'rejected',
    state: null,
  });
});

// A stand-in for the docker CLI, because a real daemon can't be made to lose one reply. It is here
// for the lane's limit: the destroy gives the running create 5 seconds first.
test('it leaves no container when Docker makes one after the destroy, and then fails the create', async () => {
  const ctx = await setupTest();

  const folder = mkdtempSync(join(tmpdir(), 'docker-lost-reply-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dockerPath = join(folder, 'docker');

  writeFileSync(
    dockerPath,
    `#!/bin/sh
cd '${folder}' || exit 1
case "$1" in
create)
  touch asked
  while [ ! -e destroyed ]; do sleep 0.05; done
  touch container
  exit 1
  ;;
rm) rm -f container; touch destroyed ;;
esac
`,
  );

  chmodSync(dockerPath, 0o755);

  const runtime = startDockerRuntime({ dockerPath, relayScript: '' });
  const creating = Promise.allSettled([runtime.create('box-1', ctx.spec, null)]);

  await waitFor(() => {
    expect(existsSync(join(folder, 'asked'))).toBeTrue();
  });

  await runtime.destroy('box-1');

  const [created] = await creating;

  expect({
    created: created.status,
    hasContainer: existsSync(join(folder, 'container')),
  }).toStrictEqual({ created: 'rejected', hasContainer: false });
});
