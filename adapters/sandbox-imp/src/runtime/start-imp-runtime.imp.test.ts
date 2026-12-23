import { expect, onTestFinished, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Guest, NetworkAccess, RuntimeSpec } from '@heynixie/sandbox';
import { GUEST_PROXY_PORT, GUEST_TOOL_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import { buildVisitFeature, createFakeProxies } from '@heynixie/sandboxes/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { setupTestRuntime } from '../test-utils/setup-test-runtime.ts';

interface KindRow {
  readonly network: NetworkAccess;
  readonly hasAnswer?: boolean;
  readonly slots?: number;
  readonly carriesOver?: boolean;
}

// These tests need a real impd and the variables that docs/runbooks/imp-isolation-tests.md names.
async function setupTest() {
  const imp = await setupTestRuntime();

  const decoder = new TextDecoder();

  const settings = { image: process.env['NIXIE_IMP_TEST_IMAGE'] ?? '' };

  const specOf = (network: NetworkAccess): RuntimeSpec => ({
    image: settings.image,
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    network,
  });

  // The imps that impd held each time a carry-over ran.
  const carriedWhile: (readonly string[])[] = [];

  const carryOver = async (from: Guest, to: Guest) => {
    const held = await imp.listHeld();

    carriedWhile.push(held);

    const files = await from.copyOut(['/root/notes']);

    await to.copyIn(files);
  };

  const buildService = () =>
    sandboxes.create({
      runtime: imp.runtime,
      guestProxies: createFakeProxies().guestProxies,
      scan: () => null,
      onFailure: () => {},
    });

  type KindsFeature = ReturnType<typeof buildVisitFeature>;

  const startFirst = (feature: KindsFeature, service: ReturnType<typeof buildService>) =>
    startTestHost({ features: [feature], services: [service] });

  const running: { host: Awaited<ReturnType<typeof startFirst>> | null } = { host: null };

  // Starts a host on the feature, or restarts the one running on it, with the service on imp.
  const startOn = async (feature: KindsFeature) => {
    const service = buildService();

    running.host =
      running.host === null
        ? await startFirst(feature, service)
        : await running.host.restart([feature], [service]);

    return running.host;
  };

  // One feature whose only kind is one of v1's, as 6a's table on the stand-in runtime has it.
  const buildKinds = (row: KindRow) => {
    const kind = {
      ...specOf(row.network),
      ...(row.hasAnswer === true ? { answer: () => Promise.resolve(new Response('ok')) } : {}),
    };

    const uses = {
      runs: sandboxes.disposable({
        name: 'run',
        ...kind,
        ...(row.slots === undefined ? {} : { slots: row.slots }),
      }),
      desk: sandboxes.persistent({
        name: 'desk',
        ...kind,
        carryOver: row.carriesOver === true ? carryOver : null,
      }),
    };

    return { uses, feature: buildVisitFeature(uses) };
  };

  const run = async (guest: Guest, script: string) => {
    const result = await guest.exec({ argv: ['sh', '-c', script] });

    return decoder.decode(result.stdout.bytes).trim();
  };

  // What the guest gets from a POST of peas to the URL: the body, or the code curl failed with.
  const readFrom = (guest: Guest, url: string) =>
    run(guest, `curl -s -m 4 --data peas '${url}' || echo "failed $?"`);

  // How many connections a GET from the guest opened: 0 when the guest was kept from the URL, and 1
  // when it connected, even if the server then hung up without an HTTP answer.
  const countConnections = (guest: Guest, url: string) =>
    run(guest, `curl -sk -m 4 -o /dev/null -w '%{num_connects}' '${url}' || true`);

  // The key each answer of the service's kinds was called with, in order.
  const answered: (string | null)[] = [];

  const answerWithKey = async (key: string | null, request: Request) => {
    answered.push(key);

    return new Response(`${String(key)} ${await request.text()}`);
  };

  const hostAddresses = (process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'] ?? '')
    .split(/[\s,]+/u)
    .filter((address) => address !== '');

  const impd = new URL(process.env['NIXIE_IMP_TEST_URL'] ?? '');

  // A URL leaves out the port its scheme defaults to.
  const defaultPorts: Readonly<Record<string, string>> = { 'https:': '443', 'http:': '80' };
  const impdPort = [impd.port, defaultPorts[impd.protocol]].find((value) => value !== '');

  return {
    imp,
    answered,
    settings,
    carriedWhile,
    specOf,

    // Starts a host, or restarts the one running, on a feature whose kinds are of the row.
    startKinds: async (row: KindRow) => {
      const built = buildKinds(row);

      const host = await startOn(built.feature);
      const visited = await host.capability().act('kinds.visit', {});

      invariant(visited.kind === 'done', visited.kind);

      const action = visited.actionID;

      return {
        runs: { open: () => built.uses.runs.open({ action }) },
        desk: { open: (key: string) => built.uses.desk.open(key, { action }) },
        remove: (key: string) =>
          host.write(built.feature, (tx) => built.uses.desk.remove(tx.wired, key)),
        cleanUp: () => host.runWorker('sandboxes.clean-up'),

        // The first round ends once the host holds the image, and the second moves the files.
        moveFiles: async () => {
          await host.runWorker('sandboxes.carry-over.kinds.desk');
          await host.runWorker('sandboxes.carry-over.kinds.desk');
        },
      };
    },
    run,
    countConnections,
    create: (network: NetworkAccess, answer: ((request: Request) => Promise<Response>) | null) =>
      imp.runtime.create(crypto.randomUUID(), specOf(network), answer),
    readAnswer: (guest: Guest) =>
      readFrom(guest, `http://127.0.0.1:${String(GUEST_TOOL_PORT)}/turn`),

    // A server on every address of this machine, as nixie or a test server would listen, and the
    // URL of each address the lane names.
    serveOnHost: () => {
      const server = Bun.serve({ hostname: '0.0.0.0', port: 0, fetch: () => new Response('host') });

      onTestFinished(() => server.stop(true));

      return hostAddresses.map((address) => `http://${address}:${String(server.port)}/`);
    },

    // impd's own addresses, at its port, as this machine reaches them.
    readImpdURLs: async () => {
      const addresses = await Bun.dns.lookup(impd.hostname, { family: 4 });

      return addresses.map((entry) => `${impd.protocol}//${entry.address}:${impdPort}/`);
    },

    // What this machine gets from the URL, which shows that something listens there.
    readHere: async (url: string) => {
      const response = await fetch(url, { tls: { rejectUnauthorized: false } });

      return String(response.status);
    },

    // A server on this machine's loopback that answers with the text. Returns its port.
    serveText: (text: string) => {
      const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(text) });

      onTestFinished(() => server.stop(true));

      return server.port ?? 0;
    },

    // Starts a host whose one feature has a persistent and a disposable kind on the runtime.
    startBench: async (network: NetworkAccess) => {
      const kit = defineFeature<object>()({
        name: 'bench',
        subjects: {},
        migrations: [],
        uses: {
          desk: sandboxes.persistent({
            name: 'desk',
            ...specOf(network),
            answer: answerWithKey,
            carryOver: null,
          }),
          run: sandboxes.disposable({ name: 'run', ...specOf(network), answer: answerWithKey }),
        },
      });

      await startTestHost({
        features: [kit.feature({ operations: {} })],
        services: [buildService()],
      });

      return kit.uses;
    },
  };
}

test('it answers each guest with its own sandbox’s answer', async () => {
  const ctx = await setupTest();

  const [garden, orchard] = await Promise.all([
    ctx.create(
      'none',
      async (request) =>
        new Response(`garden ${new URL(request.url).pathname} ${await request.text()}`),
    ),
    ctx.create('none', async (request) => new Response(`orchard ${await request.text()}`)),
  ]);

  const answers = await Promise.all([ctx.readAnswer(garden), ctx.readAnswer(orchard)]);

  expect(answers).toStrictEqual(['garden /turn peas', 'orchard peas']);
});

test('it leaves nothing listening on the guest’s port for a sandbox with no answer', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create('none', null);
  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('failed 7');
});

test('it gives a guest with no network no way to this machine or a server on it', async () => {
  const ctx = await setupTest();

  const hostURLs = ctx.serveOnHost();

  const guest = await ctx.create('none', () => Promise.resolve(new Response('answer')));
  const connections = await Promise.all(hostURLs.map((url) => ctx.countConnections(guest, url)));

  expect(connections).toStrictEqual(hostURLs.map(() => '0'));
});

test('it closes the guest’s port while the sandbox sleeps', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const guest = await ctx.imp.runtime.create(id, ctx.specOf('none'), () =>
    Promise.resolve(new Response('awake')),
  );

  await ctx.imp.runtime.sleep(id);

  // the exec wakes the imp, as a process the guest left running would find it
  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('failed 7');
});

test('it answers the guest again once a slept sandbox opens', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  await ctx.imp.runtime.create(id, ctx.specOf('none'), () =>
    Promise.resolve(new Response('first')),
  );

  await ctx.imp.runtime.sleep(id);

  const guest = await ctx.imp.runtime.open(id, ctx.specOf('none'), () =>
    Promise.resolve(new Response('again')),
  );

  invariant(guest !== null, 'the slept sandbox is still there');

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('again');
});

test('it answers the guest again after impd sleeps the imp on its own', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const guest = await ctx.imp.runtime.create(id, ctx.specOf('none'), () =>
    Promise.resolve(new Response('still here')),
  );

  // impd sleeps an imp with no exec after about a minute, past this lane's limit, and ends its
  // forward as this sleep behind the runtime's back does
  await ctx.imp.port.sleepImp(ctx.imp.toImpName(id));

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('still here');
});

test('it keeps the files of a sandbox across a sleep and an open', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const created = await ctx.imp.runtime.create(id, ctx.specOf('none'), null);

  await ctx.run(created, 'echo signed-in > /root/profile');
  await ctx.imp.runtime.sleep(id);

  const opened = await ctx.imp.runtime.open(id, ctx.specOf('none'), null);

  invariant(opened !== null, 'the slept sandbox is still there');

  const profile = await ctx.run(opened, 'cat /root/profile');

  expect(profile).toBe('signed-in');
});

test('it answers the guest of each key of a persistent kind with that key', async () => {
  const ctx = await setupTest();
  const bench = await ctx.startBench('none');

  const [garden, orchard] = await Promise.all([
    bench.desk.open('garden'),
    bench.desk.open('orchard'),
  ]);

  const gardenAnswer = await ctx.readAnswer(garden);
  const orchardAnswer = await ctx.readAnswer(orchard);

  expect({ answers: [gardenAnswer, orchardAnswer], answered: ctx.answered }).toStrictEqual({
    answers: ['garden peas', 'orchard peas'],
    answered: ['garden', 'orchard'],
  });
});

test('it answers the guest of a disposable kind with no key', async () => {
  const ctx = await setupTest();
  const bench = await ctx.startBench('none');
  const box = await bench.run.open();
  const answer = await ctx.readAnswer(box);

  expect({ answer, answered: ctx.answered }).toStrictEqual({
    answer: 'null peas',
    answered: [null],
  });
});

test('it gives a sandbox with public network its forwards and nothing else, by name or by address', async () => {
  const ctx = await setupTest();

  const guest = await ctx.imp.runtime.create(crypto.randomUUID(), ctx.specOf('public'), null, [
    { guestPort: GUEST_PROXY_PORT, hostPort: ctx.serveText('proxy') },
    { guestPort: GUEST_TUNNEL_PORT, hostPort: ctx.serveText('tunnel') },
  ]);

  const near = [...ctx.serveOnHost(), ...(await ctx.readImpdURLs())];

  const targets = [
    'https://example.com/',
    'https://1.1.1.1/',
    'https://[2606:4700:4700::1111]/',
    ...near,
  ];

  const here = await Promise.all(near.map((url) => ctx.readHere(url)));
  const direct = await Promise.all(targets.map((url) => ctx.countConnections(guest, url)));

  const forwarded = await Promise.all(
    [GUEST_PROXY_PORT, GUEST_TUNNEL_PORT].map((port) =>
      ctx.run(guest, `curl -s -m 4 'http://127.0.0.1:${String(port)}/'`),
    ),
  );

  expect({ here, direct, forwarded }).toStrictEqual({
    here: near.map(() => expect.stringMatching(/^[1-5]\d\d$/u)),
    direct: targets.map(() => '0'),
    forwarded: ['proxy', 'tunnel'],
  });
});

test('it refuses at start a kind with public network and an answer', async () => {
  const ctx = await setupTest();

  await expect(ctx.startBench('public')).rejects.toThrow(/has public network and an answer/u);
});

test.each<{ name: string; row: KindRow; heldWhileThreeAsked: number }>([
  { name: 'code_run', row: { network: 'none', slots: 2 }, heldWhileThreeAsked: 2 },
  { name: 'render', row: { network: 'none' }, heldWhileThreeAsked: 3 },
  { name: 'activity', row: { network: 'none' }, heldWhileThreeAsked: 3 },
  { name: 'fetch', row: { network: 'public' }, heldWhileThreeAsked: 3 },
])("it gives v1's $name its own imp for each use, and destroys it after", async (entry) => {
  const ctx = await setupTest();
  const kinds = await ctx.startKinds(entry.row);
  const first = await kinds.runs.open();
  const second = await kinds.runs.open();

  const third = kinds.runs.open();

  // A slot holds the third back, so only the row's count ever arrives.
  await waitFor(
    async () => {
      const held = await ctx.imp.listHeld();

      expect(held.filter((line) => line.endsWith(' running'))).toHaveLength(
        entry.heldWhileThreeAsked,
      );
    },
    { intervalMs: 250, timeoutMs: 20_000 },
  );

  const heldWhileThreeAsked = await ctx.imp.listHeld();

  await first.close();
  await second.close();

  const opened = await third;

  await opened.close();

  const afterClose = await ctx.imp.listHeld();

  expect({ heldWhileThreeAsked, afterClose }).toStrictEqual({
    heldWhileThreeAsked: Array.from(
      { length: entry.heldWhileThreeAsked },
      () => `${ctx.settings.image} running`,
    ),
    afterClose: [],
  });
});

test.each<{
  name: string;
  row: KindRow;
  replaced: { notes: string; isNew: boolean };
  carryOvers: number;
}>([
  {
    name: 'conversation',
    row: { network: 'none', hasAnswer: true },
    replaced: { notes: '', isNew: true },
    carryOvers: 0,
  },
  {
    name: 'worker',
    row: { network: 'none', hasAnswer: true },
    replaced: { notes: '', isNew: true },
    carryOvers: 0,
  },
  {
    name: 'computer',
    row: { network: 'public', carriesOver: true },
    replaced: { notes: 'kept', isNew: false },
    carryOvers: 1,
  },
])(
  "it keeps v1's $name across uses and restarts, and replaces it when its image changes",
  async (entry) => {
    const ctx = await setupTest();

    const image = ctx.settings.image;
    const nextImage = process.env['NIXIE_IMP_TEST_NEXT_IMAGE'] ?? '';

    const first = await ctx.startKinds(entry.row);
    const one = await first.desk.open('k');
    const two = await first.desk.open('k');

    await one.copyIn([{ path: '/root/notes', content: new TextEncoder().encode('kept') }]);

    const shared = await ctx.imp.listHeld();

    await one.close();
    await two.close();

    const afterClose = await ctx.imp.listHeld();
    const again = await ctx.startKinds(entry.row);
    const woken = await again.desk.open('k');
    const wokenNotes = await ctx.run(woken, 'cat /root/notes 2>/dev/null; true');

    await woken.close();

    ctx.settings.image = nextImage;

    const changed = await ctx.startKinds(entry.row);

    await changed.moveFiles();

    const replaced = await changed.desk.open('k');
    const replacedNotes = await ctx.run(replaced, 'cat /root/notes 2>/dev/null; true');

    await replaced.close();

    const afterReplace = await ctx.imp.listHeld();

    await changed.remove('k');
    await changed.cleanUp();

    const afterRemove = await ctx.imp.listHeld();

    expect({
      shared,
      afterClose,
      woken: { notes: wokenNotes, isNew: woken.isNew },
      replaced: { notes: replacedNotes, isNew: replaced.isNew },
      carriedWhile: ctx.carriedWhile,
      afterReplace,
      afterRemove,
    }).toStrictEqual({
      shared: [`${image} running`],
      afterClose: [`${image} sleeping`],
      woken: { notes: 'kept', isNew: false },
      replaced: entry.replaced,
      carriedWhile: Array.from({ length: entry.carryOvers }, () =>
        [`${image} running`, `${nextImage} running`].toSorted(),
      ),
      afterReplace: [`${nextImage} sleeping`],
      afterRemove: [],
    });
  },
);
