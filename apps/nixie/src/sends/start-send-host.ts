import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { allowAll, defineFeature, done, listOwnerSchemas, startHost } from '@heynixie/kernel';
import type {
  AttemptContext,
  Clock,
  Host,
  OperationsOf,
  ProbeResult,
  RetryRule,
} from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface SendHostPlan {
  readonly dataPath: string;
  readonly serviceURL: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // Whether the send can ask the service if an attempt landed.
  readonly hasProbe: boolean;

  // The service's HTTP client; the process that starts the host passes its own fetch.
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

export interface StartedSendHost {
  readonly host: Host<OperationsOf<readonly [ReturnType<typeof buildPostFeature>]>>;
  readonly store: Store;
  readonly post: (text: string) => Promise<{ readonly kind: string }>;
}

// What a test reads back of the one send and the questions open about it.
export interface SendState {
  readonly send: {
    readonly send_id: string;
    readonly state: string;
    readonly attempts: number;
    readonly unknown_streak: number;
    readonly next_attempt_at_ms: number | null;
  };
  readonly questions: readonly {
    readonly reason: string;
    readonly send_id: string | null;
    readonly choices: readonly string[];
  }[];
}

interface KernelRows {
  readonly kernel_sends: SendState['send'];
  readonly kernel_questions: {
    readonly reason: string;
    readonly send_id: string | null;
    readonly choices_json: string;
    readonly state: string;
  };
}

const choicesSchema = z.array(z.object({ choice: z.string() }));

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 7);

// The kernel and one synthetic feature whose send posts a note to a service, started on a SQLite
// file as a distribution starts it. Time stands still at the plan's time, so a test sets the time of
// each start.
export async function startSendHost(plan: SendHostPlan): Promise<StartedSendHost> {
  const mode = existsSync(plan.dataPath) ? 'start' : 'install';

  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const feature = buildPostFeature(plan);

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: buildStillClock(plan.atMs),
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [feature],
      policy: allowAll,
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

  const owner = started.host.capability(ownerActor, ['post.deliver']);

  return {
    host: started.host,
    store: opened.store,
    post: (text) => owner.act('post.deliver', { text }),
  };
}

// Reads the one send and the questions open about it, as the kernel last committed them.
export async function readSendState(store: Store): Promise<SendState> {
  const schema = listOwnerSchemas([]).find((owner) => owner.name === 'kernel');

  invariant(schema !== undefined, 'the kernel has an owner schema');

  const kernel = buildOwner<KernelRows>(schema.name, schema.migrations);

  const state = await store.withReadTransaction(async (tx) => {
    const tables = kernel.toTables(tx);

    const send = await tables
      .selectFrom('kernel_sends')
      .select(['send_id', 'state', 'attempts', 'unknown_streak', 'next_attempt_at_ms'])
      .executeTakeFirstOrThrow();

    const rows = await tables
      .selectFrom('kernel_questions')
      .select(['reason', 'send_id', 'choices_json'])
      .where('state', '=', 'open')
      .execute();

    const questions = rows.map((row) => {
      const choicesJSON: unknown = JSON.parse(row.choices_json);
      const choices = choicesSchema.parse(choicesJSON).map((spec) => spec.choice);

      return { reason: row.reason, send_id: row.send_id, choices };
    });

    return { send, questions };
  });

  return state;
}

function buildPostFeature(plan: SendHostPlan) {
  const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

  const deliver = kit.operation({
    description: 'Posts a note to the test service.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    apply: (tx, input) => {
      tx.send({ text: input.text });

      return Promise.resolve(done(null));
    },
    send: {
      intent: z.object({ text: z.string() }),
      retry: plan.retry,
      attempt: async (intent, context) => {
        const response = await plan.fetch(new URL('/notes', plan.serviceURL), {
          method: 'POST',
          headers: { 'idempotency-key': context.key },
          body: JSON.stringify(intent),
          signal: context.signal,
        });

        if (!response.ok) {
          throw new Error(`the service answered ${response.status}`);
        }

        return null;
      },
      ...(plan.hasProbe
        ? {
            probe: (_intent: unknown, context: Pick<AttemptContext, 'key' | 'signal'>) =>
              readNote(plan, context),
          }
        : {}),
      record: () => Promise.resolve(),
    },
  });

  return kit.feature({ operations: { 'post.deliver': deliver } });
}

// Asks the service whether a note landed under the attempt's key.
async function readNote(
  plan: SendHostPlan,
  context: Pick<AttemptContext, 'key' | 'signal'>,
): Promise<ProbeResult<null>> {
  const response = await plan.fetch(new URL(`/notes/${context.key}`, plan.serviceURL), {
    method: 'GET',
    signal: context.signal,
  });

  if (response.status === 404) {
    return { kind: 'missing' };
  }

  if (!response.ok) {
    throw new Error(`the service answered ${response.status}`);
  }

  return { kind: 'landed', sent: null };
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
