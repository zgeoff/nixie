import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import type { Actor, OperationsOf, Policy } from '@heynixie/kernel';
import { listAllReach, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createStandInBrowser } from '@heynixie/secrets/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createWallet } from '../create-wallet.ts';
import type { PayInput } from '../pay/build-pay-input.ts';
import type { Checkout, CheckoutView, DayRates } from '../types.ts';
import { buildPurse } from './build-purse.ts';
import type { HeldCards } from './build-purse.ts';
import { createFakeCheckouts } from './create-fake-checkouts.ts';

const OWNER: Actor = { id: 'owner', label: 'you' };
const ASSISTANT: Actor = { id: 'assistant', label: 'the assistant' };
const THREAD = { type: 'threads.thread', id: 'conversation' } as const;

// What asks whatever a rule says, as a distribution lists it.
const ALWAYS_ASK: ReadonlySet<string> = new Set([
  'wallet.repeat-unconfirmed',
  'wallet.unclear-total',
  'wallet.open-locked',
]);

// before-note: the payment is ready and nixie has noted nothing. after-note: nixie noted that it is
// about to type. after-press: the shop has the payment, and nixie hasn't looked at the page.
type Moment = 'after-note' | 'after-press' | 'before-note';

interface WalletQuery {
  readonly month?: string;
  readonly limit?: number;
  readonly before?: string;
}

type Destination = Parameters<Policy>[1]['impact']['destinations'][number];

interface WalletHostOptions {
  readonly keepsRefusedPage?: boolean;
  readonly startMs?: number;

  // running starts the worker loops; none by default.
  readonly workers?: 'running';
}

// The wallet on the real kernel, with the real files, secrets and threads services, and a shop that
// counts its charges.
export async function startWalletHost(options: WalletHostOptions = {}) {
  const held: HeldCards = new Map();

  const browser = createStandInBrowser();
  const checkouts = createFakeCheckouts(browser);
  const outside = createOutsideStorage();

  const cutAt = new Map<Moment, () => Promise<void>>();

  // A forgotten card's ID never comes back.
  const added = { count: 0 };

  // The text of each page that nixie kept.
  const keptPages: string[] = [];

  // What the rules heard of each payment.
  const ruled: { readonly effects: readonly string[]; readonly price: number | null }[] = [];

  // Where each payment that went out could reach.
  const places: (readonly Destination[])[] = [];

  // The operations that wait for your answer, beside what always asks.
  const asks = new Set<string>();

  // What the rates site says, or null when it fails.
  const site: { rates: DayRates | null; asked: number } = {
    rates: { dollars: { EUR: '1.09', JPY: '0.0065' }, date: '2026-12-04' },
    asked: 0,
  };

  // Runs once, as the rules judge the next payment that is about to go out.
  const queued: { run: () => void } = { run: () => {} };

  // The secrets service of the nixie that runs now.
  const scrubbing: { text: (text: string) => string } = { text: String };

  const cut = async (moment: Moment): Promise<void> => {
    const run = cutAt.get(moment);

    cutAt.delete(moment);

    await run?.();
  };

  // Fresh instances for each host, since each use binds to one running service.
  const createParts = (keepsRefusedPage = false) => {
    const purse = buildPurse(held, () => {
      void cut('before-note');
    });

    const service = secrets.create({ alsoKnown: new Set() });
    const type = browser.openBrowser(service.unsealing.pageChecks);

    scrubbing.text = service.scrubText;

    const fill: Checkout<CheckoutView>['fill'] = async (request, _view, finish) => {
      await cut('after-note');

      return service.unsealing.fillPage(request, async (opened) => {
        const report = await type(opened);

        await cut('after-press');

        return finish(report);
      });
    };

    const checkout = checkouts.buildCheckout(fill);

    const wallet = createWallet({
      checkout,
      cards: purse.cards,
      isOwner: (actor) => actor.id === OWNER.id,
      ownerName: 'marlow',
      conversionMargin: 0.03,
      rates: {
        origin: 'https://rates.example.test',
        readRates: () => {
          site.asked += 1;

          return site.rates === null
            ? Promise.reject(new Error('the site is gone'))
            : Promise.resolve(site.rates);
        },
      },
    });

    // Reproduce the older writer on the first start only. It saved the checkout
    // before returning the refusal and left the item without a purchase.
    const pay = wallet.feature.operations['wallet.pay'];

    invariant(pay.send !== undefined, 'wallet.pay sends a payment');

    const send = pay.send;
    const legacy = files.use();
    let page: Awaited<ReturnType<typeof legacy.stage>> | null = null;

    const older: typeof pay = {
      ...pay,
      send: {
        ...send,
        attempt: async (intent, context) => {
          const result = await send.attempt(intent, context);

          if (result.kind === 'unsent') {
            page = await legacy.stage({
              name: 'checkout.txt',
              mediaType: 'text/plain',
              bytes: new TextEncoder().encode('Total changed'),
            });
          }

          return result;
        },
        record: async (tx, intent, outcome) => {
          if (outcome.kind === 'done' && outcome.sent?.kind === 'unsent' && page !== null) {
            await legacy.save(tx.wired, page, {
              madeWith: { type: 'wallet.item', id: intent.itemID },
              isListed: false,
            });

            return outcome.sent.refusal;
          }

          return send.record(tx, intent, outcome);
        },
      },
    };

    const feature = keepsRefusedPage
      ? {
          ...wallet.feature,
          uses: [...wallet.feature.uses, legacy],
          operations: { ...wallet.feature.operations, 'wallet.pay': older },
        }
      : wallet.feature;

    const fileService = files.create({
      storage: outside.storage,
      userID: OWNER.id,
      threadType: THREAD.type,
      scrubBytes: (bytes) => {
        const scrubbed = service.scrubBytes(bytes);

        keptPages.push(new TextDecoder().decode(scrubbed));

        return scrubbed;
      },
      opensUploads: () => true,
      uploads: [],
    });

    const threading = threads.create({
      actorID: ASSISTANT.id,
      userID: OWNER.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: THREAD.id },
    });

    const bench = buildBench({ runStep: () => Promise.resolve() });

    return {
      wallet,
      bench,
      features: [feature, purse.feature, bench.feature] as const,
      services: [service, fileService, threading] as const,
    };
  };

  const policy: Policy = (_wired, input) => {
    if (input.operation === 'wallet.pay') {
      if (input.check.kind === 'attempt') {
        const run = queued.run;

        queued.run = () => {};

        run();
      }

      ruled.push({ effects: input.effects, price: input.impact.price ?? null });

      if (input.check.kind === 'attempt') {
        places.push(input.impact.destinations);
      }
    }

    const mustAsk =
      asks.has(input.operation) || input.effects.some((effect) => ALWAYS_ASK.has(effect));

    return Promise.resolve({
      kind: mustAsk && input.check.kind === 'new' ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });
  };

  const parts = createParts(options.keepsRefusedPage);

  const first = await startTestHost({
    features: parts.features,
    services: parts.services,
    actors: [OWNER, ASSISTANT],
    policy,
    startMs: options.startMs ?? Date.parse('2026-12-04T10:00:00Z'),
    workers: options.workers ?? 'manual',
    scrubText: (text) => scrubbing.text(text),
  });

  // The nixie that runs now, which a crash replaces.
  const running = { parts, testHost: first };

  await first.host.writePorts((wired) =>
    parts.bench.work.open(wired, { id: THREAD.id, cause: [] }),
  );

  const you = () => running.testHost.capability();

  type WalletOps = OperationsOf<typeof parts.features, typeof parts.services>;

  const assistant = () =>
    running.testHost.host.capability(ASSISTANT, listAllReach<WalletOps>(running.parts, []), {
      cause: [THREAD],
    });

  const readQuestions = async () => {
    const listed = await you().act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', () => `the questions ended ${JSON.stringify(listed)}`);

    return listed.value;
  };

  const readWallet = async (input: WalletQuery = {}) => {
    const read = await you().act('wallet.read', input);

    invariant(read.kind === 'done', () => `the read ended ${JSON.stringify(read)}`);

    return read.value;
  };

  return {
    clock: first.clock,
    checkouts,
    browser,
    held,
    keptPages,
    ruled,
    places,
    asks,
    site,
    you,
    assistant,
    readQuestions,
    readWallet,

    // How many times the shop was paid.
    countCharges: () => browser.pressed.length,
    addCard: async (label = 'garden club card', changed: { readonly isLocked?: boolean } = {}) => {
      const kept = await you().act('purse.add', { label });

      invariant(kept.kind === 'done', () => `the add ended ${JSON.stringify(kept)}`);

      added.count += 1;

      const entryID = `card-${String(added.count)}`;

      held.set(entryID, {
        entry: { type: 'purse.card', id: entryID },
        group: { type: 'purse.group', id: 'group-1' },
        label,
        version: 1,
        isLocked: changed.isLocked ?? false,
        refs: kept.value.refs,
      });

      return entryID;
    },
    readRates: () => running.testHost.runWorker('wallet.rates'),
    cleanFiles: () => running.testHost.runWorker('files.clean-up'),

    // The assistant pays 8.00 EUR at the page vue_1, unless the test says otherwise.
    pay: (input: Partial<PayInput> = {}) =>
      assistant().act('wallet.pay', {
        viewID: 'vue_1',
        submit: 'E9',
        amount: { value: '8.00', currency: 'EUR' },
        item: 'one font licence',
        ...input,
      }),
    approve: async () => {
      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'a card waits');

      const answered = await you().act('kernel.answer', {
        questionID: question.id,
        seenDescriptionVersion: question.description.version,
        choice: 'approve',
      });

      await waitForQuiet();

      return answered;
    },

    // How many kept files the storage holds.
    countKeptFiles: () => outside.held.size,

    // What an action came to.
    readResult: async (actionID: string) => {
      const read = await you().actByName('kernel.result', { actionID });

      return read.kind === 'done' ? read.value : read.kind;
    },
    readRefsToOpen: (input: unknown) =>
      running.testHost.host.readPorts((wired) => running.parts.wallet.readRefsToOpen(wired, input)),

    holdCheckoutReport: () => {
      const reached = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();

      cutAt.set('after-press', () => {
        reached.resolve();

        return released.promise;
      });

      return { reached: reached.promise, release: released.resolve };
    },
    forgetItemAfterPress: () => {
      cutAt.set('after-press', async () => {
        const log = await running.testHost.readOpenedLog();

        const item = log.find((event) => event.envelope.subject.type === 'wallet.item');

        invariant(item);

        const forgotten = await you().actByName('kernel.forget', {
          subject: item.envelope.subject,
        });

        invariant(forgotten.kind === 'done');
      });
    },
    restart: async () => {
      const next = createParts();

      running.testHost = await running.testHost.restart(next.features, next.services);

      running.parts = next;
    },
    readPaymentItem: async (actionID: string) => {
      const sends = await running.testHost.readKindPayloads('kernel.send-queued');

      const payment = z.object({
        intent: z.object({ actionID: z.literal(actionID), itemID: z.string() }),
      });

      const items = sends.flatMap((read) => {
        const parsed = read.kind === 'present' ? payment.safeParse(read.payload) : null;

        return parsed?.success === true ? [parsed.data.intent.itemID] : [];
      });

      return z.tuple([z.string()]).parse(items)[0];
    },
    readItems: () => running.testHost.readKindPayloads('wallet.item-kept'),
    readSavedPages: () => running.testHost.readKindPayloads('files.saved'),

    // Kills nixie at the moment of the next payment. The promise ends once another nixie runs on the
    // same store, with the page still open or closed.
    crashAt: (moment: Moment, page: 'closed' | 'open' = 'closed') => {
      const restarted = Promise.withResolvers<undefined>();

      const kill = async (): Promise<never> => {
        if (page === 'closed') {
          checkouts.close('vue_1');
        }

        const next = createParts();

        running.testHost = await running.testHost.crash(next.features, next.services);

        running.parts = next;

        restarted.resolve(undefined);

        // A dead process goes no further.
        return new Promise<never>(() => {});
      };

      cutAt.set(moment, kill);

      return restarted.promise;
    },

    // Runs once the next payment is queued, before its attempt looks at anything.
    onQueued: (run: () => void) => {
      queued.run = run;
    },

    // Moves the clock, then lets every worker finish what fell due.
    pass: async (waitMs: number) => {
      first.clock.advance(waitMs);

      await waitForQuiet();
    },
    writeRestored: (takenAtMs: number) =>
      running.testHost.writeRestored({ copyID: 'copy-1', takenAtMs }),

    // What the threads were told, as the log keeps it.
    readMessages: async () => {
      const payloads = await running.testHost.readKindPayloads('threads.delivered');

      return payloads.map((read) => (read.kind === 'present' ? read.payload : read.kind));
    },

    // The words of every event but those that secrets keeps.
    readWords: async () => {
      const log = await running.testHost.readOpenedLog();

      return log
        .filter((event) => !event.envelope.kind.startsWith('secrets.'))
        .flatMap((event) => event.texts)
        .join('\n');
    },
    readKinds: async () => {
      const log = await running.testHost.readOpenedLog();

      return log
        .map((event) => event.envelope.kind)
        .filter((kind) => kind.startsWith('wallet.') && kind !== 'wallet.rates-read');
    },
  };
}
