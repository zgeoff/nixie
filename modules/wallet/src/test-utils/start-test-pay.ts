import type { DatedRate, RateSource } from '@heynixie/budgets';
import type { JSONObject } from '@heynixie/log/records';
import type { ToolRun } from '@heynixie/tools/definition';
import { buildPaymentCards } from '@heynixie/vault';
import { startTestComputer, startTestVault } from '@heynixie/vault/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { walletRecordTopics } from '../record/wallet-record-topics';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { buildWalletTools } from '../tool/build-wallet-tools';
import type { WalletContext } from '../types';

export interface TestPayOptions {
  // the total that the stand-in checkout shows, as `8.00 EUR`, or null for none
  readonly pageTotal: string | null;

  // the rates the source gives, by `FROM:TO`; a pair that is absent has no rate
  readonly rates: Readonly<Record<string, DatedRate>>;
}

export interface TestCardFields {
  readonly label: string;
}

// The wallet's tools over a test vault, a card that the vault holds and a stand-in guest that shows
// a checkout. A test prepares a call as the decision point does and reads what the prepare step
// said about the card and the total.
export async function startTestPay(options: TestPayOptions) {
  const clock = createFakeClock({ startMs: Date.now() });

  const api = await startTestVault(undefined, {
    writerClock: clock,
    projections: [walletPurchasesProjection],
    recordTopics: [walletRecordTopics],
  });

  const context: WalletContext = {
    log: api.context.log,
    clock: api.context.clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  };

  api.vault.bindCards(true);

  const guest = await startTestComputer(
    { writer: api.writer },
    {
      origin: 'https://shop.example.org',
      url: 'https://shop.example.org/checkout',
      pageTotal: options.pageTotal,
      fillReply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'failed',
        origin: null,
        hasFilled: false,
        report: null,
      },
    },
  );

  const rates: RateSource = {
    readRate: (from, to) => Promise.resolve(options.rates[`${from}:${to}`] ?? null),
  };

  const service = buildPaymentCards(api.vault, context.log);

  const wallet = buildWalletTools({
    context,
    readCards: service.readCards,
    pay: { service, computer: guest.options, rates, conversionMargin: 0.03 },
  });

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: wallet.tools.map((tool) => tool.name),
    model: { model: 'm', profile: 'p' },
  };

  const addCard = async (fields: TestCardFields) => {
    const added = await api.vault.addCard({
      label: fields.label,
      secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
      group: undefined,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the card was added');

    return added.account;
  };

  const preparePay = (input: JSONObject) => {
    const tool = wallet.tools.find((candidate) => candidate.name === 'wallet.pay');

    invariant(tool?.prepare, 'wallet.pay has a prepare step');

    return tool.prepare(input, { run });
  };

  return { api, guest, wallet, addCard, preparePay };
}
