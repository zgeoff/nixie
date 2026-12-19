import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import {
  NeedsUserError,
  allowAll,
  defineFeature,
  listOwnerSchemas,
  startHost,
} from '@heynixie/kernel';
import type {
  AttemptContext,
  Clock,
  Host,
  OperationsOf,
  ProbeResult,
  RetryRule,
  Ruling,
} from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import type { Migration, Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

// Where a process waits for the test to kill it: before, after the action commits and before the
// claim; after, once the service answered and before the outcome commits.
type HoldPoint = 'none' | 'before' | 'after';

export interface SendHostPlan {
  readonly dataPath: string;
  readonly serviceURL: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // Whether the send can ask the service if an attempt landed.
  readonly hasProbe: boolean;
  readonly hold: HoldPoint;

  // The service's HTTP client; the process that starts the host passes its own fetch.
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

export interface StartedSendHost {
  readonly host: Host<OperationsOf<readonly [ReturnType<typeof buildPostFeature>]>>;
  readonly store: Store;
  readonly post: (text: string) => Promise<{ readonly kind: string }>;

  // Fills in the code the service asked for, and approves the next attempt.
  readonly answerAsk: (code: string) => Promise<{ readonly kind: string }>;
  readonly pause: () => Promise<{ readonly kind: string }>;
  readonly resume: () => Promise<{ readonly kind: string }>;
}

// What a test reads back of the one send, the questions open about it, and how many outcomes the
// feature recorded.
export interface SendState {
  readonly send: {
    readonly send_id: string;
    readonly action_id: string;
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
  readonly recorded: number;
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

const postMigrations: readonly Migration[] = [
  {
    name: 'create-records',
    up: (db) =>
      db.schema
        .createTable('post_records')
        .addColumn('record_id', 'text', (column) => column.primaryKey())
        .execute(),
  },
];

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
      policy: (_wired, input) =>
        input.check.kind === 'attempt' && plan.hold === 'before'
          ? holdForKill(plan, 'before')
          : allowAll(),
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

  const owner = started.host.capability(ownerActor, [
    'post.deliver',
    'kernel.questions',
    'kernel.answer',
    'kernel.pause',
    'kernel.resume',
  ]);

  return {
    host: started.host,
    store: opened.store,
    post: (text) => owner.act('post.deliver', { text }, { once: 'thread-1/call-1' }),
    pause: () => owner.act('kernel.pause', {}),
    resume: () => owner.act('kernel.resume', {}),
    answerAsk: async (code) => {
      const listed = await owner.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'an attempt asked a readable question');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits: [{ path: ['code'], value: code }],
      });
    },
  };
}

// Reads the one send, the questions open about it, and the outcomes the feature recorded, as the
// host last committed them.
export async function readSendState(store: Store): Promise<SendState> {
  const schema = listOwnerSchemas([]).find((owner) => owner.name === 'kernel');

  invariant(schema !== undefined, 'the kernel has an owner schema');

  const kernel = buildOwner<KernelRows>(schema.name, schema.migrations);
  const post = buildOwner<PostTables>('post', postMigrations);

  const state = await store.withReadTransaction(async (tx) => {
    const tables = kernel.toTables(tx);

    const send = await tables
      .selectFrom('kernel_sends')
      .select(['send_id', 'action_id', 'state', 'attempts', 'unknown_streak', 'next_attempt_at_ms'])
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

    const records = await post
      .toTables(tx)
      .selectFrom('post_records')
      .select('record_id')
      .execute();

    return { send, questions, recorded: records.length };
  });

  return state;
}

interface PostTables {
  readonly post_records: { record_id: string };
}

function buildPostFeature(plan: SendHostPlan) {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: { record: { shortIDPrefix: 'rec' } },
    migrations: postMigrations,
  });

  const records = kit.projection({
    name: 'records',
    version: '1',
    kinds: ['post.recorded'],
    reset: async (db) => {
      await db.deleteFrom('post_records').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('post_records').values({ record_id: event.subject.id }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('post_records').where('record_id', '=', event.subject.id).execute();
    },
  });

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
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: plan.retry,
      attempt: async (intent, context) => {
        const response = await plan.fetch(new URL('/notes', plan.serviceURL), {
          method: 'POST',
          headers: { 'idempotency-key': context.key },
          body: JSON.stringify({ ...intent, code: context.given?.['code'] ?? null }),
          signal: context.signal,
        });

        // The service takes the note only with a code, which it asks the user for.
        if (response.status === 428) {
          throw new NeedsUserError('test-service asks: What is the code?', {
            fields: [{ label: 'Code', value: '', edit: { path: ['code'], kind: 'text' } }],
          });
        }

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
      record: async (tx, _intent, outcome) => {
        if (outcome.kind !== 'done') {
          return;
        }

        if (plan.hold === 'after') {
          await holdForKill(plan, 'after');
        }

        await tx.append({
          kind: 'post.recorded',
          subject: tx.newSubject('post.record'),
          clear: {},
        });
      },
    },
  });

  return kit.feature({ projections: [records], operations: { 'post.deliver': deliver } });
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

// Tells the service where the process waits, then waits until the test kills it.
async function holdForKill(plan: SendHostPlan, point: HoldPoint): Promise<Ruling> {
  await plan.fetch(new URL(`/holds/${point}`, plan.serviceURL), { method: 'POST' });

  return new Promise<Ruling>(() => {});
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
