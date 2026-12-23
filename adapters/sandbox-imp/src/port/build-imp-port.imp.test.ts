import { expect, onTestFinished, test } from 'bun:test';
import { GUEST_TOOL_PORT, STOP_GRACE_MS, runCommand } from '@heynixie/sandbox';
import { startToolRelay } from '../routing/start-tool-relay.ts';
import { toProcessIO } from '../sandbox/to-process-io.ts';
import type { ImpPolicyMode } from '../types.ts';
import { buildImpPort } from './build-imp-port.ts';

// These tests need a real impd, which docs/runbooks/imp-isolation-tests.md sets up, and an image
// with sh and curl.
function setupTest() {
  const url = process.env['NIXIE_IMP_TEST_URL'] ?? '';
  const port = buildImpPort({ url, token: process.env['NIXIE_IMP_TEST_TOKEN'] ?? '' });

  const decoder = new TextDecoder();

  const createImp = async (policy: ImpPolicyMode) => {
    const name = `nixie-test-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;

    onTestFinished(() => port.removeImp(name));

    await port.createImp({
      name,
      image: process.env['NIXIE_IMP_TEST_IMAGE'] ?? '',
      vcpus: 1,
      memoryMib: 512,
      diskMib: 4096,
      labels: { 'nixie-sandbox': 'port-test' },
      policy,
    });

    return name;
  };

  const run = async (name: string, script: string) => {
    const exec = await port.openExec(name, ['sh', '-c', script], {
      env: {},
      killGraceMs: STOP_GRACE_MS,
    });

    await exec.started;

    const result = await runCommand(toProcessIO(exec, STOP_GRACE_MS), undefined, undefined);

    return decoder.decode(result.stdout.bytes).trim();
  };

  // The HTTP status a GET from the guest gets, or 000 when it never connects.
  const readStatus = (name: string, target: string) =>
    run(name, `curl -sk -m 4 -o /dev/null -w '%{http_code}' '${target}' || true`);

  // How many connections a GET from the guest opened: 0 when the guest was kept from the target, and
  // 1 when it connected, even if the target then hung up without an HTTP answer.
  const countConnections = (name: string, target: string) =>
    run(name, `curl -sk -m 4 -o /dev/null -w '%{num_connects}' '${target}' || true`);

  const impd = new URL(url);

  // A URL leaves out the port its scheme defaults to.
  const defaultPorts: Readonly<Record<string, string>> = { 'https:': '443', 'http:': '80' };
  const impdPort = [impd.port, defaultPorts[impd.protocol]].find((value) => value !== '');

  const hostAddresses = (process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'] ?? '')
    .split(/[\s,]+/u)
    .filter((address) => address !== '');

  return {
    port,
    createImp,
    run,
    readStatus,
    countConnections,

    // A listener on every address of this machine, which a reverse forward from the guest reaches.
    serveAnswer: () => {
      const server = Bun.serve({
        hostname: '0.0.0.0',
        port: 0,
        fetch: () => new Response('nixie'),
      });

      onTestFinished(() => server.stop(true));

      return server.port ?? 0;
    },
    openForward: (name: string, listenerPort: number) => {
      const forward = port.openReverseForward(name, GUEST_TOOL_PORT, (accept) => {
        startToolRelay({ host: '127.0.0.1', port: listenerPort }, accept);
      });

      onTestFinished(() => {
        forward.stop();
      });

      return forward;
    },

    // impd's own addresses at its port, which a guest must never reach.
    readImpdTargets: async () => {
      const addresses = await Bun.dns.lookup(impd.hostname, { family: 4 });

      return addresses.map((entry) => `${impd.protocol}//${entry.address}:${impdPort}/`);
    },

    // Each address of this machine that the lane names, at the port of a listener.
    listHostTargets: (listenerPort: number) =>
      hostAddresses.map((address) => `http://${address}:${String(listenerPort)}/`),

    // The status this machine gets from the target, which shows that something listens there.
    readStatusHere: async (target: string) => {
      const response = await fetch(target, { tls: { rejectUnauthorized: false } });

      return String(response.status);
    },
  };
}

test('it sleeps an imp and wakes it with its files', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('none');

  await ctx.run(name, 'echo signed-in > /root/profile');
  await ctx.port.sleepImp(name);

  const slept = await ctx.port.readImpState(name);

  await ctx.port.wakeImp(name);

  const woken = await ctx.port.readImpState(name);
  const profile = await ctx.run(name, 'cat /root/profile');

  expect({ slept, woken, profile }).toStrictEqual({
    slept: 'sleeping',
    woken: 'running',
    profile: 'signed-in',
  });
});

test('it gives an imp with public policy the internet', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('public');
  const status = await ctx.readStatus(name, 'https://example.com/');

  expect(status).toBe('200');
});

test('it gives an imp with no network nothing outside', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('none');
  const status = await ctx.readStatus(name, 'https://example.com/');

  expect(status).toBe('000');
});

test('it carries what the guest sends to its port to a listener on this machine', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('none');

  const forward = ctx.openForward(name, ctx.serveAnswer());

  await forward.listening;

  const answer = await ctx.run(name, `curl -s -m 4 http://127.0.0.1:${String(GUEST_TOOL_PORT)}/`);

  expect(answer).toBe('nixie');
});

test('it keeps an imp with public policy from this machine and from impd while the internet answers', async () => {
  const ctx = setupTest();
  const listenerPort = ctx.serveAnswer();
  const targets = [...ctx.listHostTargets(listenerPort), ...(await ctx.readImpdTargets())];

  const name = await ctx.createImp('public');
  const here = await Promise.all(targets.map((target) => ctx.readStatusHere(target)));
  const fromGuest = await Promise.all(targets.map((target) => ctx.countConnections(name, target)));
  const internet = await ctx.readStatus(name, 'https://example.com/');

  expect({ here, fromGuest, internet }).toStrictEqual({
    here: targets.map(() => expect.stringMatching(/^[1-5]\d\d$/u)),
    fromGuest: targets.map(() => '0'),
    internet: '200',
  });
});

test('it ends a reverse forward when impd sleeps the imp, and carries the guest again once reopened', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('none');

  const listenerPort = ctx.serveAnswer();
  const forward = ctx.openForward(name, listenerPort);

  await forward.listening;

  // impd sleeps an imp on its own after about a minute with no exec, past this lane's limit, and
  // ends its forwards as this sleep does
  await ctx.port.sleepImp(name);

  const ended = await forward.ended;
  const lost = await ctx.run(name, `curl -s -m 4 http://127.0.0.1:${String(GUEST_TOOL_PORT)}/`);

  const reopened = ctx.openForward(name, listenerPort);

  await reopened.listening;

  const answer = await ctx.run(name, `curl -s -m 4 http://127.0.0.1:${String(GUEST_TOOL_PORT)}/`);

  expect({ ended: ended.kind, lost, answer }).toStrictEqual({
    ended: 'lost',
    lost: '',
    answer: 'nixie',
  });
});

test('it takes a sleep of an imp that already sleeps as no error', async () => {
  const ctx = setupTest();

  const name = await ctx.createImp('none');

  await ctx.port.sleepImp(name);

  await expect(ctx.port.sleepImp(name)).resolves.toBeUndefined();
});
