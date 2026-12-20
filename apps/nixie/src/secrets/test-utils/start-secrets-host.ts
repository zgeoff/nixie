import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { allowAll, defineFeature, done, refuse, startHost } from '@heynixie/kernel';
import type { Clock, Host, IDSource, OperationsOf } from '@heynixie/kernel';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { FetchWithSecret, PutSecret } from '@heynixie/secrets';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

// Where a process waits for the kill: once the provider renewed the sign-in and before nixie keeps
// the new token; once a remove committed and before nixie tells the provider; or once the provider
// answered the revoke and before nixie writes what it said.
export type SecretsHoldPoint = 'none' | 'after-token' | 'before-revoke' | 'after-revoke';

// The ways out a distribution hands the service and its features: the network adapter's.
type WaysOut = Parameters<typeof withSecrets>[0];

export interface SecretsHostPlan {
  readonly dataPath: string;
  readonly providerOrigin: string;
  readonly mailOrigin: string;
  readonly atMs: number;
  readonly hold: SecretsHoldPoint;
  readonly network: WaysOut;
  readonly ids: IDSource;

  // Tells the test where the process waits, before it waits for the kill.
  readonly sayHeld: (point: SecretsHoldPoint) => Promise<void>;
}

interface RemovedList {
  readonly kept: readonly { readonly ref: string; readonly isEnded: boolean }[];
  readonly removed: readonly { readonly ref: string; readonly outcome: string }[];
}

export interface StartedSecretsHost {
  readonly host: Host<OperationsOf<readonly [ReturnType<typeof buildMailFeature>['feature']]>>;
  readonly scrubText: (text: string) => string;
  readonly connect: (value: string) => Promise<string>;

  // Puts each secret in one transaction, and returns their refs in order.
  readonly putAll: (secrets: readonly PutSecret[]) => Promise<readonly string[]>;
  readonly read: (account: string) => Promise<{ readonly kind: string }>;
  readonly disconnect: (account: string) => Promise<{ readonly kind: string }>;
  readonly list: () => Promise<RemovedList>;

  // Opens the feed of an account, which the mail service holds open.
  readonly openFeed: (account: string) => Promise<Response>;

  // What each secrets.removed event says in the clear, in log order.
  readonly readRemovedEvents: () => Promise<readonly unknown[]>;

  // How many stored values the log still holds sealed, erased ones left out.
  readonly countSealedValues: () => Promise<number>;
}

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);

// The kernel, the secrets service and one mail feature over a renewing sign-in, started on a
// SQLite file as a distribution starts them. Time stands still at the plan's time.
export async function startSecretsHost(plan: SecretsHostPlan): Promise<StartedSecretsHost> {
  const mode = existsSync(plan.dataPath) ? 'start' : 'install';

  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${JSON.stringify(opened)}`);

  const service = secrets.create({ send: makeHeldSend(plan) });
  const web = withSecrets(plan.network, service.unsealing);
  const mail = buildMailFeature(plan, web.fetch);

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: buildStillClock(plan.atMs),
      ids: plan.ids,
      features: [mail.feature],
      services: [service],
      scrubText: service.scrubText,
      policy: () => allowAll(),
      policyTimeoutMs: 5000,
      actors: [{ role: 'owner', label: 'Owner' }],
      outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
      coreSubjects: [],
      bind: () => {},
    },
    { mode },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const ownerActor = started.host.actors.get('owner');

  invariant(ownerActor !== undefined, 'the host has no owner actor');

  const owner = started.host.capability(ownerActor, ['mail.read', 'mail.disconnect']);

  return {
    host: started.host,
    scrubText: service.scrubText,
    connect: (value) =>
      started.host.writePorts((wired) =>
        mail.accounts.put({ wired }, { value, label: 'the inbox' }),
      ),
    putAll: (given) =>
      started.host.writePorts(async (wired) => {
        const refs: string[] = [];

        for (const secret of given) {
          const ref = await mail.accounts.put({ wired }, secret);

          refs.push(ref);
        }

        return refs;
      }),
    read: (account) => owner.act('mail.read', { account }),
    disconnect: (account) => owner.act('mail.disconnect', { account }),
    list: () => started.host.readPorts((wired) => mail.accounts.list({ wired })),
    openFeed: (account) =>
      web.fetch(`${plan.mailOrigin}/feed`, { secret: mail.accounts.seal(account) }),
    readRemovedEvents: async () => {
      const rows = await readEvents(opened.store, 'secrets.removed');

      return rows.map((row): unknown => JSON.parse(row.clear));
    },
    countSealedValues: async () => {
      const rows = await readEvents(opened.store, 'secrets.secret-stored');

      return rows.filter((row) => row.payload !== null).length;
    },
  };
}

const ACCOUNT = z.object({ account: z.string() });

// A mail account over a renewing sign-in at the plan's provider. It never sees a token.
function buildMailFeature(plan: SecretsHostPlan, fetch: FetchWithSecret) {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: {
      accounts: secrets.use({
        type: 'account',
        sites: {
          origins: [plan.mailOrigin],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        signIn: {
          tokenURL: `${plan.providerOrigin}/token`,
          revokeURL: `${plan.providerOrigin}/revoke`,
          origins: [plan.providerOrigin],
          clientID: 'nixie-garden',
          clientSecret: {
            read: () => Promise.resolve({ kind: 'present', value: 'client-secret-marrow-9' }),
          },
        },
      }),
    },
  });

  const accounts = kit.uses.accounts;

  const read = kit.operation({
    description: 'Reads the inbox of an account.',
    input: ACCOUNT,
    output: z.object({ text: z.string() }),
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [{ kind: 'host', id: new URL(plan.mailOrigin).host }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Read the inbox.', fields: [] }),
    apply: (tx, input) => tx.send({ account: input.account }),
    send: {
      intent: ACCOUNT,
      retry: { kind: 'repeatable' },
      waitMs: 3000,
      attempt: async (intent, context) => {
        const reply = await fetch(`${plan.mailOrigin}/inbox`, {
          secret: accounts.seal(intent.account),
          signal: context.signal,
        });

        return reply.text();
      },
      record: (_tx, _intent, outcome) => {
        const text = outcome.kind === 'done' ? outcome.sent : null;
        const answer = text === null ? undefined : done({ text });

        return Promise.resolve(answer);
      },
    },
  });

  const disconnect = kit.operation({
    description: 'Disconnects an account.',
    input: ACCOUNT,
    output: z.null(),
    refusal: z.object({ kind: z.literal('no-such-account') }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Disconnect the account.', fields: [] }),
    apply: async (tx, input) => {
      const isRemoved = await accounts.remove(tx, input.account);

      return isRemoved ? done(null) : refuse({ kind: 'no-such-account' as const });
    },
  });

  return {
    accounts,
    feature: kit.feature({ operations: { 'mail.read': read, 'mail.disconnect': disconnect } }),
  };
}

// The service's own way out, which stops where the plan holds.
function makeHeldSend(plan: SecretsHostPlan) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;

    if (plan.hold === 'before-revoke' && path === '/revoke') {
      return holdForKill(plan);
    }

    const reply = await plan.network.fetch(url, init);

    const isHeldAfter =
      (plan.hold === 'after-token' && path === '/token') ||
      (plan.hold === 'after-revoke' && path === '/revoke');

    return isHeldAfter ? holdForKill(plan) : reply;
  };
}

async function holdForKill(plan: SecretsHostPlan): Promise<never> {
  await plan.sayHeld(plan.hold);

  return new Promise<never>(() => {});
}

// A clock whose time never moves: each sleep lasts until its signal aborts, as when a worker wakes.
function buildStillClock(atMs: number): Clock {
  return {
    now: () => atMs,
    sleep: (_durationMs, signal) => {
      const woken = Promise.withResolvers<undefined>();

      signal.addEventListener(
        'abort',
        () => {
          woken.resolve(undefined);
        },
        { once: true },
      );

      if (signal.aborted) {
        woken.resolve(undefined);
      }

      return woken.promise;
    },
  };
}

function readEvents(store: Store, kind: string) {
  return store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select(['clear', 'payload'])
      .where('kind', '=', kind)
      .orderBy('seq')
      .execute(),
  );
}
