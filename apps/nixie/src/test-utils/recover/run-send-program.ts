// The program that recover-send.test.ts kills during a send: the real kernel on a store file, with
// one feature that sends. Delete it once the test can kill the real nixie in the first feature that
// ships and sends.
import { existsSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { defineFeature, done } from '@heynixie/kernel';
import { manualClock, startInstalledHost } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { systemIDs } from '../../start/system-ids.ts';

interface PostTables {
  readonly post_records: { record_id: string };
}

const HOUR_MS = 3_600_000;

// The delay before a send whose answer was cut goes again.
const RETRY_WAIT_MS = 30_000;

// One key for both processes, so the second opens what the first wrote.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 7);
const NOTHING = z.object({});
const [dataPath = '', serviceURL = ''] = process.argv.slice(2);
const isNew = !existsSync(dataPath);

const opened = await openSqliteStore(dataPath, {
  log: throwHookFailure,
});

invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

const clock = manualClock(0);
const progress = { isAttempting: false };

const started = await startInstalledHost(opened.store, {
  isNew,
  keyRing: openLocalKeyRing(ROOT_KEY),
  clock,
  ids: systemIDs,
  roles: { owner: 'Owner' },
  features: [buildPostFeature()],
});

invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

const ownerActor = started.host.actors.get('owner');

invariant(ownerActor !== undefined, 'the host has no owner actor');

const you = started.host.capability(ownerActor, ['post.deliver', 'post.count']);

const sending = you.act(
  'post.deliver',
  { text: 'north' },
  { once: 'thread-1/call-1', waitForOutcomeMs: HOUR_MS },
);

// nixie sets when a send that a kill cut goes again only once it has started. The time stands still
// from the attempt on, so its limit never cuts it, and before the service would forget the key.
while (!progress.isAttempting) {
  if (clock.now() < HOUR_MS / 2) {
    clock.advance(RETRY_WAIT_MS);
  }

  await Bun.sleep(20);
}

const result = await sending;
const recorded = await you.act('post.count', {});

await started.host.stop({ graceMs: 0 });

console.log(JSON.stringify({ result, recorded }));

function buildPostFeature() {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: { record: { shortIDPrefix: 'rec', forget: 'plain' } },
    migrations: [
      {
        name: 'create-records',
        up: (db) =>
          db.schema
            .createTable('post_records')
            .addColumn('record_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const records = kit.projection({
    name: 'records',
    version: 1,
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
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: { kind: 'with-key', windowMs: HOUR_MS },
      attempt: async (intent, context) => {
        progress.isAttempting = true;

        const response = await fetch(new URL('/notes', serviceURL), {
          method: 'POST',
          headers: { 'idempotency-key': context.key },
          body: JSON.stringify(intent),
          signal: context.signal,
        });

        invariant(response.ok, `the service answered ${response.status}`);

        return null;
      },
      record: async (tx, _intent, outcome) => {
        if (outcome.kind === 'done') {
          await tx.append({ kind: 'post.recorded', subject: tx.newSubject('post.record') });
        }
      },
    },
  });

  const count = kit.operation({
    description: 'Counts the posts that nixie recorded as sent.',
    input: NOTHING,
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the posts.', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('post_records').select('record_id').execute();

      return done(rows.length);
    },
  });

  return kit.feature({
    projections: [records],
    operations: { 'post.deliver': deliver, 'post.count': count },
  });
}
