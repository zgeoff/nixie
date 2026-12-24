import { expect, test } from 'bun:test';
import type { PricedRequest } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';

async function setupTest() {
  const lines: unknown[] = [];
  const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const kit = defineFeature<object>()({
    name: 'ledger',
    subjects: { page: { shortIDPrefix: 'pge', neverForgotten: true } },
    migrations: [],
  });

  const ledger = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'counted',
        version: 1,
        kinds: ['ledger.counted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  // Writes a line, then does what the test says.
  const recordThen = kit.port(async (tx, next: () => void) => {
    await tx.append({ kind: 'ledger.counted', subject: tx.newSubject('ledger.page'), clear: {} });

    next();
  });

  // The agent runs its hook in a port like this one.
  const runInPort = kit.port((tx, work: (wired: WiredTx) => Promise<void>) => work(tx.wired));

  const testHost = await startTestHost({
    features: [models.feature, ledger],
    services: [secrets.create({ alsoKnown: new Set() })],
    startMs: 1_000_000,
  });

  await waitForQuiet();

  const act = (operation: string, input: object) =>
    testHost.capability().actByName(operation, input);

  await act('models.connect', { provider: 'orchard', key: 'key-1' });
  await act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const refused: PricedRequest = {
    feature: 'conversation',
    purpose: 'turn',
    threadID: 'thread-1',
    turnID: 'turn-1',
    run: null,
    requestID: 'request-1',
    startedAtMs: 1_000_000,
    startedSeq: Number.MAX_SAFE_INTEGER,
    provider: 'orchard',
    model: 'pear-1',
    error: 'auth',
    usage: null,
    isFree: true,
  };

  return {
    lines,
    refused,
    endRequest: (onRequestPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>) => {
      const agentModel = models.buildAgentModel({
        tasks: { feature: 'tasks', needsPrice: () => Promise.resolve(false) },
        readSandboxHost: () => ({ isReady: true }),
        alsoWakesOn: [],
        log: (...line) => {
          lines.push(line);
        },
        onRequestPriced,
      });

      return testHost.host.writePorts((wired) =>
        runInPort(wired, async (inner) => {
          await agentModel.onRequestPriced?.(inner, refused);
        }),
      );
    },
    recordThen,
    readKinds: async () => {
      const log = await testHost.readOpenedLog();

      return log
        .map((event) => event.envelope.kind)
        .filter((kind) => kind === 'models.key-refused' || kind === 'ledger.counted');
    },
  };
}

test('it tells the distribution of a request once its own note is kept', async () => {
  const ctx = await setupTest();

  const heard: PricedRequest[] = [];

  await ctx.endRequest((wired, end) => {
    heard.push(end);

    return ctx.recordThen(wired, () => {});
  });

  expect({ heard, kinds: await ctx.readKinds(), lines: ctx.lines }).toStrictEqual({
    heard: [ctx.refused],
    kinds: ['models.key-refused', 'ledger.counted'],
    lines: [],
  });
});

test('it keeps the note of a refused key when the distribution throws after a write, and logs why', async () => {
  const ctx = await setupTest();

  await ctx.endRequest(async (wired) => {
    await ctx.recordThen(wired, () => {});

    throw new Error('the ledger is full');
  });

  expect({ kinds: await ctx.readKinds(), lines: ctx.lines }).toStrictEqual({
    kinds: ['models.key-refused'],
    lines: [
      [
        'models.hook_failed',
        { hook: 'onRequestPriced', requestID: 'request-1', error: 'the ledger is full' },
        'warn',
      ],
    ],
  });
});

test("it keeps the note when the distribution's own port throws inside its write", async () => {
  const ctx = await setupTest();

  await ctx.endRequest((wired) =>
    ctx.recordThen(wired, () => {
      throw new Error('the ledger is full');
    }),
  );

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual(['models.key-refused']);
});
