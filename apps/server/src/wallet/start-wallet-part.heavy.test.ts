import { expect, onTestFinished, test } from 'bun:test';
import { buildComputerTools } from '@heynixie/connectors/computer';
import type { JSONObject } from '@heynixie/log/records';
import type { ToolRun } from '@heynixie/tools/definition';
import { startTestComputer, startTestVault } from '@heynixie/vault/test-utils';
import { walletPurchasesProjection, walletRecordTopics } from '@heynixie/wallet';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildCleanup } from '../server/build-cleanup';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { startWalletPart } from './start-wallet-part';

async function setupTest() {
  const api = await startTestVault(undefined, {
    writerClock: createFakeClock({ startMs: 1_800_000_000_000 }),
    projections: [walletPurchasesProjection],
    recordTopics: [walletRecordTopics],
  });

  const guest = await startTestComputer(
    { writer: api.writer },
    {
      origin: 'https://shop.example.org',
      url: 'https://shop.example.org/checkout',
      pageTotal: '8.00 EUR',
      fillReply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'failed',
        origin: null,
        hasFilled: false,
        stoppedAt: 'checks',
        report: null,
      },
    },
  );

  const cleanup = buildCleanup();

  onTestFinished(() => cleanup.stop());

  const recording = buildRecordingFetch(() =>
    Response.json({ date: '2026-12-04', rates: { USD: 1.09 } }),
  );

  const wallet = await startWalletPart(
    {
      vault: api.vault,
      computer: buildComputerTools(guest.options),
      cleanup,
      conversionMargin: 0.03,
      ratesURL: 'https://rates.example/v1',
      fetch: recording.fetch,
    },
    api.context,
  );

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: wallet.tools.map((tool) => tool.name),
    model: { model: 'm', profile: 'p' },
  };

  return {
    recording,
    tab: guest.tab,
    addCard: () =>
      api.vault.addCard({
        label: 'garden club card',
        secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
        group: undefined,
        guard: () => Promise.resolve(true),
      }),
    preparePay: (input: JSONObject) => {
      const tool = wallet.tools.find((candidate) => candidate.name === 'wallet.pay');

      invariant(tool?.prepare, 'wallet.pay has a prepare step');

      return tool.prepare(input, { run });
    },
  };
}

test("it reads the rate of a purchase priced outside dollars through the server's fetch", async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  await ctx.preparePay({
    tab: ctx.tab,
    amount: { value: '8.00', currency: 'EUR' },
    item: 'one font licence',
    submit: 'E12',
  });

  expect(ctx.recording.requests).toStrictEqual([
    { method: 'GET', url: 'https://rates.example/v1/latest?base=EUR&symbols=USD' },
  ]);
});
