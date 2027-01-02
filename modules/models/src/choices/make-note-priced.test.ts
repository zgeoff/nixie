import { expect, test } from 'bun:test';
import type { PricedRequest } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest() {
  const lines: unknown[] = [];
  const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

  const kit = defineFeature<object>()({
    name: 'ledger',
    subjects: { page: { shortIDPrefix: 'pge', forget: 'never' } },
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

  const ctx = await startTestDistribution(
    () => ({ features: [models.withInspection(EMPTY_MODEL_INSPECTION), ledger] as const }),
    {
      startsAt: 1_000_000,
    },
  );

  const connected = await ctx.owner.act('models.connect', {
    provider: 'orchard',
    key: 'garden-key-1',
    label: 'Cherry',
  });

  const connectionID = connected.connectionID;

  await ctx.owner.act('models.allow', { connectionID, purpose: 'conversation' });

  await ctx.owner.act('models.choose', {
    conversation: { connectionID, provider: 'orchard', model: 'pear-1' },
  });

  const refused: PricedRequest = {
    feature: 'conversation',
    purpose: 'turn',
    connectionID,
    threadID: 'thread-1',
    turnID: 'turn-1',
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
        readSandboxHost: () => ({ isReady: true }),
        alsoWakesOn: [],
        log: (...line) => {
          lines.push(line);
        },
        onRequestPriced,
      });

      return ctx.kernel.host.writePorts((wired) =>
        runInPort(wired, async (inner) => {
          await agentModel.onRequestPriced?.(inner, refused);
        }),
      );
    },
    recordThen,
    readKinds: async () => {
      const log = await ctx.kernel.readOpenedLog();

      return log
        .map((event) => event.envelope.kind)
        .filter((kind) => kind === 'models.account-refused' || kind === 'ledger.counted');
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
    kinds: ['models.account-refused', 'ledger.counted'],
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
    kinds: ['models.account-refused'],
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

  expect(kinds).toStrictEqual(['models.account-refused']);
});
