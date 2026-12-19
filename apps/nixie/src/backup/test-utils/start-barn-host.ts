import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { allowAll, defineFeature, done, startHost } from '@heynixie/kernel';
import type { AttemptContext, Clock, ProbeResult, RetryRule } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface BarnPlan {
  readonly path: string;
  readonly atMs: number;
  readonly retry: RetryRule;

  // What the service answers each letter, given the key it was posted under.
  readonly post: (key: string) => Promise<string>;
  readonly probe?: (key: string) => ProbeResult<string>;

  // Wraps the store, so a test can cut a start short.
  readonly wrap?: (store: Store) => Store;
}

// One key for every start, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 9);

// The kernel on a SQLite file, with one feature that posts letters and keeps notes it can forget.
// Time stands still at the plan's time, so a test sets the time of each start.
export async function startBarnHost(plan: BarnPlan) {
  const mode = existsSync(plan.path) ? 'start' : 'install';

  const opened = await openSqliteStore(plan.path, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const started = await startHost(
    {
      store: plan.wrap?.(opened.store) ?? opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: buildStillClock(plan.atMs),
      ids: {
        uuid: () => crypto.randomUUID(),
        bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      },
      features: [buildBarnFeature(plan)],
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

  const host = started.host;
  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the installation keeps its owner');

  const capability = host.capabilityAllExcept(owner, []);

  return {
    store: opened.store,
    capability,
    stop: () => host.stop(),
    readWrappedKeys: () =>
      opened.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_keys')
          .select('wrapped')
          .execute();

        return rows.map((row) => row.wrapped);
      }),
    readSends: async () => {
      const page = await capability.act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.flatMap((record) => record.sends.map((send) => send.outcome));
    },
    readQuestions: async () => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      return listed.value.map((question) => question.reason.kind);
    },
    readHolds: async () => {
      const status = await capability.act('kernel.status', {});

      invariant(status.kind === 'done', `the status read ended ${status.kind}`);

      return status.value.holds.map((hold) => hold.reason).toSorted();
    },
  };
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

const LETTER = z.object({ letter: z.string() });
const NOTE = z.object({ note: z.string() });

function buildBarnFeature(plan: BarnPlan) {
  const kit = defineFeature<object>()({
    name: 'barn',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: [],
  });

  const inside = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const probe = plan.probe;

  const notes = kit.projection({
    name: 'notes',
    version: '1',
    kinds: ['barn.noted'],
    reset: async () => {},
    apply: async () => {},
    forget: async () => {},
  });

  const post = kit.operation({
    description: 'Posts a letter.',
    input: LETTER,
    output: z.string(),
    impact: () => ({ ...inside, destinations: [{ kind: 'host', id: 'post.test' }] }),
    describe: (input) => ({ sentence: `Post ${input.letter}.`, fields: [] }),
    apply: (tx, input) => tx.send({ letter: input.letter }),
    send: {
      intent: LETTER,
      retry: plan.retry,
      attempt: (_intent, context) => plan.post(context.key),
      ...(probe === undefined
        ? {}
        : {
            probe: (_intent: unknown, context: Pick<AttemptContext, 'key'>) =>
              Promise.resolve(probe(context.key)),
          }),
      record: (_tx, _intent, outcome) => {
        const posted = outcome.kind === 'done' ? done(outcome.sent ?? 'posted') : undefined;

        return Promise.resolve(posted);
      },
    },
  });

  const note = kit.operation({
    description: 'Keeps a note.',
    input: NOTE,
    output: z.string(),
    impact: () => inside,
    describe: () => ({ sentence: 'Keep a note.', fields: [] }),
    apply: async (tx, input) => {
      const subject = tx.newSubject('barn.note');

      await tx.append({ kind: 'barn.noted', subject, payload: { note: input.note } });

      return done(subject.id);
    },
  });

  const read = kit.operation({
    description: 'Says whether a note was forgotten.',
    input: NOTE,
    output: z.boolean(),
    impact: () => ({ ...inside, changesData: false }),
    describe: () => ({ sentence: 'Read a note.', fields: [] }),
    apply: async (tx, input) => {
      const isErased = await tx.readIsErased({ type: 'barn.note', id: input.note });

      return done(isErased);
    },
  });

  return kit.feature({
    projections: [notes],
    operations: { 'barn.post': post, 'barn.note': note, 'barn.read': read },
  });
}
