import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolTarget } from '@heynixie/sandbox';
import type { TestImpdOptions } from '@impz/testing';
import { startFakeImp } from '../test-utils/start-fake-imp.ts';
import { startImpSandboxes } from './start-imp-sandboxes.ts';

async function setupTest(options: TestImpdOptions = {}) {
  const imp = await startFakeImp(options);
  const directory = await mkdtemp(join(tmpdir(), 'sandbox-imp-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const socketPath = join(directory, 'tools.sock');

  const tools = Bun.serve({
    unix: socketPath,
    fetch: (request) =>
      Response.json({
        path: new URL(request.url).pathname,
        authorization: request.headers.get('authorization'),
      }),
  });

  onTestFinished(() => tools.stop(true));

  const startAdapter = (toolTarget?: ToolTarget) =>
    startImpSandboxes({
      port: imp.port,
      toolTarget: () => toolTarget ?? { path: socketPath },
      guestToolPort: imp.guestToolPort,
    });

  return {
    imp,
    directory,
    adapter: startAdapter(),
    startAdapter,
    readInputs: (procedure: string) =>
      imp.impd.calls.filter((call) => call.procedure === procedure).map((call) => call.input),
    readImpNames: async () => {
      const imps = await imp.impd.client.imps.list();

      return imps.map((row) => row.name).toSorted();
    },
  };
}

test('it creates the imp with no network policy, out of every backup, under its owner label', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  expect(ctx.readInputs('imps/create')).toStrictEqual([
    expect.objectContaining({
      name: sandbox.id,
      image: 'nixie-guest',
      vcpus: 1,
      memoryMib: 256,
      diskMib: 1024,
      labels: { 'nixie-owner': 'garden' },
      policy: { mode: 'none', allow: [] },
      backup: false,
    }),
  ]);
});

test('it refuses a sandbox on an impd without the backup opt-out, naming the feature impd must offer', async () => {
  const ctx = await setupTest({ features: { backupOptOut: false } });

  const creating = ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  await expect(creating).rejects.toThrow(
    'impd does not offer features.backupOptOut, so it cannot leave a sandbox out of its backups and nixie holds no sandbox. Run nixie on an impd that offers features.backupOptOut.',
  );
});

test('it refuses a sandbox on an impd that does not enforce egress, naming the feature, before it creates an imp', async () => {
  const ctx = await setupTest();

  const adapter = startImpSandboxes({
    port: {
      ...ctx.imp.port,
      readFeatures: async (signal) => {
        const features = await ctx.imp.port.readFeatures(signal);

        return { ...features, isEgressEnforced: false };
      },
    },
    toolTarget: () => ({ path: join(ctx.directory, 'tools.sock') }),
    guestToolPort: ctx.imp.guestToolPort,
  });

  const creating = adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  await expect(creating).rejects.toThrow(
    'impd does not report egress.isEnforced as true, so it cannot keep a sandbox off the network and nixie holds no sandbox. Run nixie on an impd that enforces egress.',
  );

  expect(ctx.readInputs('imps/create')).toStrictEqual([]);
});

test("it fails a create that impd refuses with impd's code and message, and leaves no imp", async () => {
  const ctx = await setupTest();

  ctx.imp.impd.fail('imps/create', {
    code: 'PRECONDITION_FAILED',
    status: 412,
    message: 'Not possible on this host',
  });

  const creating = ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  await expect(creating).rejects.toThrow(
    'impd refused the create: PRECONDITION_FAILED Not possible on this host',
  );

  const names = await ctx.readImpNames();

  expect(names).toStrictEqual([]);
});

test('it refuses a spec under the smallest guest impd boots before it calls impd', async () => {
  const ctx = await setupTest();

  const creating = ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 64 },
    toolRoute: false,
  });

  await expect(creating).rejects.toThrow('a sandbox needs at least 1024 MiB of disk, not 64');

  expect(ctx.readInputs('imps/create')).toStrictEqual([]);
});

test("it names each field of the input that impd's check refuses", async () => {
  const ctx = await setupTest();

  const creating = ctx.imp.port.createImp({
    name: 'Not-A-Name',
    image: 'nixie-guest',
    vcpus: 1,
    memoryMib: 256,
    diskMib: 1024,
    labels: { 'nixie-owner': 'garden' },
    policy: 'none',
  });

  await expect(creating).rejects.toThrow(
    'impd refused the create: BAD_REQUEST Input validation failed (name: must be a lowercase letter',
  );
});

test('it lets the guest reach its tool target through the reverse forward', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  });

  const route = await sandbox.toolRoute();

  const result = await sandbox.exec({
    argv: [
      process.execPath,
      '-e',
      'const r = await fetch(process.env.TOOL_URL + "/mcp", { headers: { authorization: "Bearer run-token" } }); console.log(await r.text())',
    ],
    env: { TOOL_URL: route?.url ?? '' },
  });

  const answer: unknown = JSON.parse(new TextDecoder().decode(result.stdout.bytes));

  expect({ route, answer }).toStrictEqual({
    route: { url: `http://127.0.0.1:${String(ctx.imp.guestToolPort)}` },
    answer: { path: '/mcp', authorization: 'Bearer run-token' },
  });
});

test('it fails only the guest connection to a tool target that is down', async () => {
  const ctx = await setupTest();

  const adapter = ctx.startAdapter({ path: join(ctx.directory, 'missing.sock') });

  const sandbox = await adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  });

  const route = await sandbox.toolRoute();

  const result = await sandbox.exec({
    argv: [
      process.execPath,
      '-e',
      'await fetch(process.env.TOOL_URL).catch(() => console.log("failed")); console.log("alive")',
    ],
    env: { TOOL_URL: route?.url ?? '' },
  });

  expect(new TextDecoder().decode(result.stdout.bytes)).toBe('failed\nalive\n');
});

test('it opens no forward for a sandbox with no tool route', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  const route = await sandbox.toolRoute();
  const isForwarded = await ctx.imp.probeForward(sandbox.id);

  expect({ route, isForwarded }).toStrictEqual({ route: null, isForwarded: false });
});

test('it carries framed messages on a spawn stream, and a stop sends SIGTERM', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  const stream = await sandbox.spawn({ argv: ['cat'], maxMessageBytes: 1024 });

  await stream.send(new TextEncoder().encode('sow the peas'));

  const iterator = stream.messages[Symbol.asyncIterator]();

  const echoed = await iterator.next();
  const exit = await stream.stop();

  const echoedText =
    echoed.value instanceof Uint8Array ? new TextDecoder().decode(echoed.value) : null;

  expect({
    echoed: echoedText,
    signal: exit.signal,
    signals: ctx.imp.execs.map((exec) => exec.signals),
  }).toStrictEqual({ echoed: 'sow the peas', signal: 'SIGTERM', signals: [['SIGTERM']] });
});

test('it cuts exec output past 1 MiB, and passes the command env alone', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  const result = await sandbox.exec({
    argv: ['head', '-c', '2000000', '/dev/zero'],
    env: { HOME: '/tmp' },
  });

  expect({
    length: result.stdout.bytes.length,
    isCut: result.stdout.isCut,
    env: ctx.imp.execs.map((exec) => exec.options.env),
  }).toStrictEqual({ length: 1024 * 1024, isCut: true, env: [{ HOME: '/tmp' }] });
});

test('it copies a file in and back out, and lists it, through the guest', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  const folder = join(ctx.directory, 'beds');

  await sandbox.copyIn([
    { path: join(folder, 'north/peas.txt'), content: new TextEncoder().encode('row 1') },
  ]);

  const [copied] = await sandbox.copyOut([join(folder, 'north/peas.txt')]);
  const listed = await sandbox.readFilePaths(folder);

  expect({ text: new TextDecoder().decode(copied?.content), listed }).toStrictEqual({
    text: 'row 1',
    listed: ['north/peas.txt'],
  });
});

test('it refuses a guest path that climbs', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  await expect(sandbox.copyOut(['/tmp/../etc/passwd'])).rejects.toThrow('must not climb');
});

test('it lets a restarted adapter remove the imps of an owner that the last one made', async () => {
  const ctx = await setupTest();

  const spec = {
    image: 'nixie-guest',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  };

  await ctx.adapter.create({ ...spec, owner: 'garden' });
  await ctx.adapter.create({ ...spec, owner: 'garden' });

  const kept = await ctx.adapter.create({ ...spec, owner: 'orchard' });
  const removed = await ctx.startAdapter().removeOwned('garden');
  const names = await ctx.readImpNames();

  expect({ removed, names }).toStrictEqual({ removed: 2, names: [kept.id] });
});

test('it destroys the imp once, however often destroy is called', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  });

  await Promise.all([sandbox.destroy(), sandbox.destroy()]);

  const names = await ctx.readImpNames();

  expect({ names, destroys: ctx.readInputs('imps/destroy') }).toStrictEqual({
    names: [],
    destroys: [{ name: sandbox.id }],
  });
});

test('it asks impd again on a destroy after one that failed, and removes the imp', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  ctx.imp.removalsToRefuse = 1;

  const first = await Promise.allSettled([sandbox.destroy()]);
  const second = await Promise.allSettled([sandbox.destroy()]);
  const names = await ctx.readImpNames();

  expect({
    first: first[0]?.status,
    second: second[0]?.status,
    removals: ctx.imp.removals,
    names,
  }).toStrictEqual({
    first: 'rejected',
    second: 'fulfilled',
    removals: [sandbox.id, sandbox.id],
    names: [],
  });
});

test('it calls impd once after a destroy that succeeded', async () => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  await sandbox.destroy();
  await sandbox.destroy();

  expect(ctx.imp.removals).toStrictEqual([sandbox.id]);
});

test.each([
  ['a count', 3, { kind: 'count', kills: 3 }],
  ['no memory.events file', 'missing', { kind: 'unsupported' }],
  ['a connection that drops', 'lost', { kind: 'failed' }],
] as const)('it reads the memory kills of a guest with %s', async (_name, memoryKills, read) => {
  const ctx = await setupTest();

  const sandbox = await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  ctx.imp.memoryKills = memoryKills;

  const kills = await sandbox.readMemoryKills();

  expect(kills).toStrictEqual(read);
});

test('it adds an image pinned by digest under its name', async () => {
  const ctx = await setupTest();

  await ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  expect(ctx.imp.imageAdds).toStrictEqual([
    {
      name: 'nixie-guest',
      digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
  ]);
});

test('it adds nothing when impd holds the name at the same digest', async () => {
  const ctx = await setupTest();

  ctx.imp.images.set('nixie-guest', {
    name: 'nixie-guest',
    digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  await ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  expect(ctx.imp.imageAdds).toStrictEqual([]);
});

test.each([
  ['a reference with no digest', 'example.test/guest:latest', 'is not pinned by digest'],
  [
    'a name impd holds at another digest',
    'example.test/guest@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    'not sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  ],
])('it refuses %s', async (_name, ref, message) => {
  const ctx = await setupTest();

  ctx.imp.images.set('nixie-guest', {
    name: 'nixie-guest',
    digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  await expect(ctx.adapter.addImage({ name: 'nixie-guest', ref })).rejects.toThrow(message);
});

test('it names the image and its reference when impd refuses the add', async () => {
  const ctx = await setupTest();

  ctx.imp.refuseImageAdd = true;

  const adding = ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  await expect(adding).rejects.toThrow(
    'impd did not add the image nixie-guest from example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
});

test('it adds nothing when impd built the name from a reference pinned at the same digest', async () => {
  const ctx = await setupTest();

  ctx.imp.images.set('nixie-guest', {
    name: 'nixie-guest',
    digest: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    ref: 'mirror.example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  await ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  expect(ctx.imp.imageAdds).toStrictEqual([]);
});

test('it adds nothing, and succeeds, when impd holds the name and would refuse an add', async () => {
  const ctx = await setupTest();

  ctx.imp.refuseImageAdd = true;

  ctx.imp.images.set('nixie-guest', {
    name: 'nixie-guest',
    digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  await ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  expect(ctx.imp.imageAdds).toStrictEqual([]);
});

test('it adds an image again before a create when impd removed it after the add', async () => {
  const ctx = await setupTest();

  await ctx.adapter.addImage({
    name: 'nixie-guest',
    ref: 'example.test/guest@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });

  ctx.imp.images.clear();

  await ctx.adapter.create({
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  expect(ctx.imp.imageAdds.length).toBe(2);
});

test('it reports the runtime ready while impd answers', async () => {
  const ctx = await setupTest();
  const report = await ctx.adapter.checkRuntime();

  expect(report).toStrictEqual({ isReady: true, reason: null });
});

test('it reports the runtime unready when impd does not answer', async () => {
  const ctx = await setupTest();

  ctx.imp.impd.fail('system/info', { status: 503, body: {} });

  const report = await ctx.adapter.checkRuntime();

  expect(report).toStrictEqual({
    isReady: false,
    reason: expect.stringMatching(/^impd is not ready: /u),
  });
});

test.each(['8.0.0', '10.0.0'])(
  'it reports the runtime unready on an impd of version %s, which imp client 9 does not speak',
  async (version) => {
    const ctx = await setupTest({ version });
    const report = await ctx.adapter.checkRuntime();

    expect(report).toStrictEqual({
      isReady: false,
      reason: expect.stringContaining(`impd ${version} does not speak imp client 9.`),
    });
  },
);
