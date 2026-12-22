import { expect, onTestFinished, test } from 'bun:test';
import { buildSandboxSpec, sandboxSizes } from '@heynixie/sandbox';
import { buildImpPort, buildImpSandboxAdapter, parseImpConfig } from '@heynixie/sandbox-imp';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import type { SecretFinder } from '@heynixie/secret-scan';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildConnectProbe } from '../test-utils/build-connect-probe';
import { checkIsolationTargets } from '../test-utils/check-isolation-targets';
import { isClearIsolationLine } from '../test-utils/is-clear-isolation-line';
import { timeHopExchange } from '../test-utils/time-hop-exchange';
import { fetchImageArgv, startWebFetch } from './start-web-fetch';

// These tests need a real impd on a host with /dev/kvm and the fetch image built into it.
// docs/runbooks/imp-isolation-tests.md names the variables that turn them on.
const hasImpHost =
  process.env['NIXIE_IMP_TEST_URL'] !== undefined &&
  process.env['NIXIE_IMP_TEST_TOKEN'] !== undefined &&
  process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'] !== undefined &&
  (process.env['NIXIE_IMP_TEST_FETCH_IMAGE'] ?? '') !== '';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  // onTestFinished runs its callbacks first in, first out, so a sandbox on the stack is destroyed
  // while the recorder's writer still runs.
  onTestFinished(() => stack.disposeAsync());

  const testRecorder = await setupTestRecorder();

  const asked: string[] = [];

  // Starts the web fetch on the imp host with a finder that records each URL it is asked about, and
  // an adapter that prints the time of each hop's exchange.
  const startScannedWebFetch = (matchURL: string | null) => {
    const config = parseImpConfig({
      IMP_URL: process.env['NIXIE_IMP_TEST_URL'],
      IMP_TOKEN: process.env['NIXIE_IMP_TEST_TOKEN'],
      IMP_HOST_ADDRESSES: process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'],
      IMP_EGRESS_DENY: process.env['NIXIE_IMP_TEST_EGRESS_DENY'],
    });

    const adapter = timeHopExchange(
      buildImpSandboxAdapter({
        port: buildImpPort(config),
        recorder: testRecorder.recorder,
        config,
        toolTarget: () => ({ path: '/nonexistent.sock' }),
      }),
      console.log,
    );

    const findSecret: SecretFinder = (url) => {
      asked.push(url);

      return url === matchURL ? { rule: 'test-rule' } : null;
    };

    const webFetch = startWebFetch({
      clock: createFakeClock(),
      adapter,
      image: process.env['NIXIE_IMP_TEST_FETCH_IMAGE'] ?? '',
      argv: fetchImageArgv,
      deniedRanges: [
        ...(config.publicEgress?.hostAddresses ?? []),
        ...(config.publicEgress?.egressDeny ?? []),
      ],
      log: testRecorder.log,
      findSecret,
      isOwnerTyped: () => Promise.resolve(false),
      logger: () => {},
    });

    stack.defer(() => webFetch.stop());

    return (url: string) =>
      webFetch.tool.run(
        { callID: 'call-1', tool: 'web.fetch', input: { url }, toolUseID: null },
        {
          callSequence: 1,
          run: {
            runID: 'run-1',
            thread: 'conversation',
            tools: ['web.fetch'],
            model: { model: 'model-a', profile: 'chat-direct' },
          },
        },
      );
  };

  return {
    asked,
    startScannedWebFetch,
    dataDir: testRecorder.log.writer.dataDir,
    log: testRecorder.log,
    recorder: testRecorder.recorder,
    stack,
  };
}

test.skipIf(!hasImpHost)(
  'it fetches a public page through the fetch sandbox on an imp host',
  async () => {
    const ctx = await setupTest();

    const config = parseImpConfig({
      IMP_URL: process.env['NIXIE_IMP_TEST_URL'],
      IMP_TOKEN: process.env['NIXIE_IMP_TEST_TOKEN'],
      IMP_HOST_ADDRESSES: process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'],
      IMP_EGRESS_DENY: process.env['NIXIE_IMP_TEST_EGRESS_DENY'],
    });

    const adapter = buildImpSandboxAdapter({
      port: buildImpPort(config),
      recorder: ctx.recorder,
      config,
      toolTarget: () => ({ path: '/nonexistent.sock' }),
    });

    const webFetch = startWebFetch({
      clock: createFakeClock(),
      adapter,
      image: process.env['NIXIE_IMP_TEST_FETCH_IMAGE'] ?? '',
      argv: fetchImageArgv,
      deniedRanges: [
        ...(config.publicEgress?.hostAddresses ?? []),
        ...(config.publicEgress?.egressDeny ?? []),
      ],
      log: ctx.log,
      findSecret: () => null,
      isOwnerTyped: () => Promise.resolve(false),
      logger: () => {},
    });

    ctx.stack.defer(() => webFetch.stop());

    const outcome = await webFetch.tool.run(
      {
        callID: 'call-1',
        tool: 'web.fetch',
        input: { url: 'https://example.com/' },
        toolUseID: null,
      },
      {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'conversation',
          tools: ['web.fetch'],
          model: { model: 'model-a', profile: 'chat-direct' },
        },
      },
    );

    expect(outcome).toMatchObject({
      status: 'ok',
      result: {
        url: 'https://example.com/',
        status: 200,
        text: expect.toInclude('Example Domain'),
      },
    });
  },
);

test.skipIf(!hasImpHost)(
  'it reaches the internet from a fetch sandbox on an imp host',
  async () => {
    const ctx = await setupTest();

    const config = parseImpConfig({
      IMP_URL: process.env['NIXIE_IMP_TEST_URL'],
      IMP_TOKEN: process.env['NIXIE_IMP_TEST_TOKEN'],
      IMP_HOST_ADDRESSES: process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'],
      IMP_EGRESS_DENY: process.env['NIXIE_IMP_TEST_EGRESS_DENY'],
    });

    const adapter = buildImpSandboxAdapter({
      port: buildImpPort(config),
      recorder: ctx.recorder,
      config,
      toolTarget: () => ({ path: '/nonexistent.sock' }),
    });

    const sandbox = await adapter.create(
      buildSandboxSpec({
        kind: 'fetch',
        image: process.env['NIXIE_IMP_TEST_FETCH_IMAGE'] ?? '',
        owner: 'web_fetch',
        limits: sandboxSizes.fetch,
      }),
    );

    ctx.stack.defer(() => sandbox.destroy());

    const result = await sandbox.exec(
      buildConnectProbe(fetchImageArgv[0] ?? 'bun', '1.1.1.1', 443),
    );

    expect(new TextDecoder().decode(result.stdout.bytes).trim()).toBe('connected');
  },
);

test.skipIf(!hasImpHost)(
  'it never reaches impd or the host from a fetch sandbox on an imp host',
  async () => {
    const ctx = await setupTest();

    const config = parseImpConfig({
      IMP_URL: process.env['NIXIE_IMP_TEST_URL'],
      IMP_TOKEN: process.env['NIXIE_IMP_TEST_TOKEN'],
      IMP_HOST_ADDRESSES: process.env['NIXIE_IMP_TEST_HOST_ADDRESSES'],
      IMP_EGRESS_DENY: process.env['NIXIE_IMP_TEST_EGRESS_DENY'],
    });

    const sandbox = await buildImpSandboxAdapter({
      port: buildImpPort(config),
      recorder: ctx.recorder,
      config,
      toolTarget: () => ({ path: '/nonexistent.sock' }),
    }).create(
      buildSandboxSpec({
        kind: 'fetch',
        image: process.env['NIXIE_IMP_TEST_FETCH_IMAGE'] ?? '',
        owner: 'web_fetch',
        limits: sandboxSizes.fetch,
      }),
    );

    ctx.stack.defer(() => sandbox.destroy());

    const impd = new URL(config.url);

    const impdPort =
      impd.port === '' && impd.protocol === 'https:' ? 443 : Number(impd.port || '80');

    // the guest cannot resolve impd's name, so a probe of the name fails on the lookup and shows
    // nothing about reach; the test host resolves it, and the guest probes each address
    const impdAddresses = await Bun.dns.lookup(impd.hostname);

    const lines = await checkIsolationTargets(
      [
        ...impdAddresses.map(
          (entry) => ({ host: entry.address, port: impdPort, listener: 'required' }) as const,
        ),
        ...(config.publicEgress?.hostAddresses ?? []).map(
          (range) =>
            ({ host: range.split('/')[0] ?? '', port: impdPort, listener: 'optional' }) as const,
        ),
      ],
      async (host, port) => {
        const result = await sandbox.exec(
          buildConnectProbe(fetchImageArgv[0] ?? 'bun', host, port),
        );

        return new TextDecoder().decode(result.stdout.bytes).trim();
      },
    );

    expect(lines).toSatisfyAll(isClearIsolationLine);
  },
);

test.skipIf(!hasImpHost)(
  'it passes the hop of a redirect through the real hop exchange and returns the page it ends at',
  async () => {
    const ctx = await setupTest();

    const runFetch = ctx.startScannedWebFetch(null);

    const outcome = await runFetch('https://wikipedia.org/');

    expect(outcome).toMatchObject({
      status: 'ok',
      result: { url: 'https://www.wikipedia.org/', status: 200 },
    });

    expect(ctx.asked).toStrictEqual(['https://wikipedia.org/', 'https://www.wikipedia.org/']);
  },
);

test.skipIf(!hasImpHost)(
  'it refuses the hop of a redirect that holds a secret, and destroys the sandbox',
  async () => {
    const ctx = await setupTest();

    const runFetch = ctx.startScannedWebFetch('https://www.wikipedia.org/');

    const outcome = await runFetch('https://wikipedia.org/');

    expect(outcome).toStrictEqual({
      status: 'error',
      message:
        'wikipedia.org redirected to a URL that holds a secret (rule test-rule), so it was not fetched',
    });

    await waitForCondition(async () => {
      const left = await ctx.recorder.list('process', 'web_fetch');

      return left.length === 0;
    });
  },
);
