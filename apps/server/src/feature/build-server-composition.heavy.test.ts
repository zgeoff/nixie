import { expect, onTestFinished, test } from 'bun:test';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actionSettlers } from '@heynixie/actions';
import { messageRecordKinds, sessionHooks } from '@heynixie/api';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import { writeTestMigratedData } from '@heynixie/log/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import type { PaymentCards } from '@heynixie/wallet';
import { seedPurchase } from '@heynixie/wallet/test-utils';
import invariant from 'tiny-invariant';
import type { ServerPartValues } from '../part/server-part-values';
import { startServer } from '../server/start-server';
import { createTestClient } from '../test-utils/create-test-client';
import { writeBootFiles } from '../test-utils/write-boot-files';
import type { PartDeclaration } from '../types';
import { buildServerComposition } from './build-server-composition';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'cards-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const files = await writeBootFiles(directory, 'http://127.0.0.1:9', {
    config: ['wallet: {}'],
    secrets: [],
    isGoogleOff: true,
    isCodeOff: true,
    isDevicesOff: true,
  });

  await writeTestMigratedData(files.dataDir);

  const bindings: boolean[] = [];

  const card = {
    account: 'd47ghn2w1a',
    label: 'Studio',
    group: 'Supplies',
    fingerprint: 'studio-print',
    isLocked: false,
  };

  const cards: PaymentCards = {
    probeEntryChanged: () => Promise.resolve(false),
    readSummary: (_log, account) => {
      const summary = account === card.account ? { ...card, isForgotten: false } : null;

      return Promise.resolve(summary);
    },
    bindCards: (enabled) => {
      bindings.push(enabled);
    },
    readCards: () => Promise.resolve([card]),
    readEntryFacts: () => Promise.resolve(null),
    probeHeldKey: () => false,
    holdTap: (_actionID, run) => run(),
    fillCard: () => Promise.resolve({ kind: 'not_found' }),
    buildScans: () => {
      throw new Error('no payment expected');
    },
    buildHeldValues: () => [],
    readScrubber: () => Promise.resolve((text) => text),
    writeFillFailure: () => Promise.reject(new Error('no payment expected')),
  };

  const composition = buildServerComposition({
    name: 'payment_cards',
    needs: [],
    start: () => Promise.resolve(cards),
  });

  const sandboxes = buildStubSandboxes();

  const options = {
    configPath: files.configPath,
    manifestPath: files.manifestPath,
    sopsArgv: [files.sopsPath],
    log: () => {},
    createSandboxAdapter: () => sandboxes.adapter,
  };

  return {
    directory,
    bindings,
    card,
    composition,
    options,
  };
}

test('it starts wallet without a vault, reads spending and an approval from the replacement, and unwinds a later failure', async () => {
  const ctx = await setupTest();

  const settlers = actionSettlers.list();
  const seen: unknown[] = [];
  const bindingsAtWorkStop: boolean[][] = [];

  const endpoint: PartDeclaration<ServerPartValues, 'tool_endpoint'> = {
    name: 'tool_endpoint',
    needs: ['inputs', 'actions', 'context'],
    start: async (parts) => {
      await parts.get('inputs').work.defer(() => {
        bindingsAtWorkStop.push([...ctx.bindings]);
      });

      const actions = parts.get('actions');
      const context = parts.get('context').apiContext;

      const tool = actions.featureTools.computer.find(
        (candidate) => candidate.name === 'wallet.read',
      );

      invariant(tool);

      await seedPurchase(
        { ...context, definitions: () => ({ snapshotHash: 'sha256:paper' }) },
        { card: ctx.card.fingerprint, chargedMicros: 4_600_000 },
      );

      const read = await tool.run(
        buildMockToolCall({ tool: tool.name, input: {} }),
        buildMockToolContext(),
      );

      const approvals = await Promise.all(
        context.bodyFieldReaders.map((reader) =>
          reader(
            context.log,
            {
              tool: 'wallet.pay',
              callSequence: 1,
              thread: 'conversation',
              input: {
                tab: 'page',
                submit: 'buy',
                amount: { value: '4.60', currency: 'USD' },
                item: 'paper',
              },
              expectWindow: {
                account: ctx.card.account,
                origin: 'https://shop.example.test',
                total: '4.60 USD',
              },
            },
            'UTC',
          ),
        ),
      );

      seen.push(
        actions.connectors.has('wallet.pay'),
        read,
        approvals.find((approval) => approval.status === 'fields'),
      );

      throw new Error('endpoint unavailable');
    },
  };

  const declarations = ctx.composition.declarations.map((part) =>
    part.name === 'tool_endpoint' ? endpoint : part,
  );

  const started = startServer({
    ...ctx.options,
    composition: { ...ctx.composition, declarations },
  });

  await Promise.allSettled([started]);

  expect(started).rejects.toThrow('endpoint unavailable');

  expect(seen).toMatchObject([
    true,
    {
      status: 'ok',
      result: { cards: [{ card: ctx.card.account, label: 'Studio', spent: '4.60' }] },
    },
    { status: 'fields', fields: { label: 'Studio', group: 'Supplies', card: ctx.card.account } },
  ]);

  expect(bindingsAtWorkStop).toStrictEqual([[true]]);
  expect(ctx.bindings).toStrictEqual([true, false]);
  expect(actionSettlers.list()).toStrictEqual(settlers);
});

test('it serves the replacement’s cards over the wallet API with no vault configured', async () => {
  const ctx = await setupTest();

  const events = new Map<string, Readonly<Record<string, unknown>>>();

  const server = await startServer({
    ...ctx.options,
    composition: ctx.composition,
    log: (name, fields) => {
      events.set(name, fields ?? {});
    },
  });

  try {
    await server.ready;

    const api = await createTestClient({
      waitForLogEvent: (name) => Promise.resolve(events.get(name) ?? {}),
    });

    const spending = await api.client.wallet.spending({ month: '2026-04' });

    expect(spending.cards[0]).toStrictEqual({
      shortID: ctx.card.account,
      label: 'Studio',
      spent: '0.00',
    });
  } finally {
    await server.stop();
  }

  expect(ctx.bindings).toStrictEqual([true, false]);
});

test('it serves wallet and a call together through replacement providers without vault or push', async () => {
  const ctx = await setupTest();

  const directory = join(ctx.directory, 'definitions');

  await appendFile(
    ctx.options.configPath,
    '\nvoice:\n  provider: grok-voice\n  credential: deployment:studio\n',
  );

  await mkdir(join(directory, 'voice'));
  await writeFile(join(directory, 'nixie.yaml'), 'format: 5\n');

  await writeFile(
    join(directory, 'voice', 'voice.yaml'),
    'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.08\n',
  );

  const speech = buildFakeSpeechLayer();

  const provider: PartDeclaration<ServerPartValues, 'speech'> = {
    name: 'speech',
    feature: 'voice',
    needs: [],
    start: () => Promise.resolve({ layer: speech, fake: null }),
  };

  const declarations = ctx.composition.declarations.map((part) =>
    part.name === 'speech' ? provider : part,
  );

  const events = new Map<string, Readonly<Record<string, unknown>>>();

  const hooks = sessionHooks.list();
  const kinds = messageRecordKinds.list();

  const server = await startServer({
    ...ctx.options,
    composition: { ...ctx.composition, declarations },
    log: (name, fields) => {
      events.set(name, fields ?? {});
    },
  });

  try {
    await server.ready;

    const api = await createTestClient({
      waitForLogEvent: (name) => Promise.resolve(events.get(name) ?? {}),
    });

    const started = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

    await api.client.calls.connect({ callID: started.callID });

    const spending = await api.client.wallet.spending({ month: '2026-04' });

    expect(spending.cards).toStrictEqual([
      { shortID: ctx.card.account, label: 'Studio', spent: '0.00' },
      { shortID: null, label: 'Forgotten cards', spent: '0.00' },
    ]);
  } finally {
    await server.stop();
  }

  expect(ctx.bindings).toStrictEqual([true, false]);
  expect(speech.calls.map((call) => call.method)).toStrictEqual(['open', 'close']);
  expect([sessionHooks.list(), messageRecordKinds.list()]).toStrictEqual([hooks, kinds]);
});
