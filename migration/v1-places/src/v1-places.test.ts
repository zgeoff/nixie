import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { Policy } from '@heynixie/kernel';
import { createPlaces } from '@heynixie/places';
import { runImport } from '@heynixie/v1-import';
import {
  buildV1Record,
  createKernelTestTarget,
  createV1Source,
  createV1TestSource,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import { v1Rules } from '@heynixie/v1-rules';
import { buildMockV1RuleSource, buildV1RuleSQL } from '@heynixie/v1-rules/test-utils';
import invariant from 'tiny-invariant';
import { buildV1PlaceSQL } from './test-utils/build-v1-place-sql.ts';
import type { V1PlaceSeed } from './test-utils/build-v1-place-sql.ts';
import { v1Places } from './v1-places.ts';

interface V1Contents {
  readonly places: readonly V1PlaceSeed[];
  readonly removals?: readonly string[];
  readonly sealed?: readonly V1SealedRecord[];
  readonly records?: readonly ReturnType<typeof buildV1Record>[];

  // the destinations of v1's two block rules, the sites first
  readonly blocked?: { readonly sites: readonly string[]; readonly personal: readonly string[] };
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-places-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The lists of the newest start, and what isBlocked last said of the site each act asks about.
  const held: { places: ReturnType<typeof createPlaces> | null } = { places: null };

  const asked: { site: string | null; answer: { readonly sinceSeq: number } | null } = {
    site: null,
    answer: null,
  };

  // A policy reads a list as rules does, so it asks isBlocked the way the app will.
  const policy: Policy = async (wired) => {
    if (asked.site !== null && held.places !== null) {
      asked.answer = await held.places.isBlocked(wired, { kind: 'host', id: asked.site });
    }

    return { kind: 'allow', reason: { text: 'the test policy', credits: [], detail: {} } };
  };

  const kernel = createKernelTestTarget({
    policy,
    build: (actors) => {
      held.places = createPlaces({ isYou: (actor) => actor.id === actors.owner.id, own: [] });

      return { features: [held.places.feature], services: [] };
    },
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    // v1's record of one change to a rule, a place added to the rule of blocked sites unless told.
    buildRuleChange: (sequence: number, payload: Readonly<Record<string, unknown>>) =>
      buildV1Record({
        sequence,
        kind: 'rules.runtime_changed',
        thread: null,
        payload: JSON.stringify({
          changeID: `c-${String(sequence)}`,
          ruleID: 'place-blocked',
          changedBy: 'owner',
          reason: 'Added a place to the blocked rule',
          ...payload,
        }),
      }),

    // Imports a stopped synthetic v1 through the general importer, with the rules importer beside
    // this one, since it claims the tables that hold the blocks.
    importV1: async (contents: V1Contents) => {
      const sealed = contents.sealed ?? [];

      const blockRules = [
        { id: 'place-blocked', outcome: 'deny', destinations: contents.blocked?.sites ?? [] },
        {
          id: 'place-blocked-personal',
          outcome: 'deny',
          destinations: contents.blocked?.personal ?? [],
        },
      ].filter((rule) => rule.destinations.length > 0);

      const rules = buildMockV1RuleSource(blockRules);

      const recordedAt = new Set(
        [...sealed.map((one) => one.record), ...(contents.records ?? [])].map(
          (record) => record.sequence,
        ),
      );

      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraRecords: [
          ...contents.places
            .filter((place) => !recordedAt.has(place.addedSequence))
            .map((place) =>
              buildV1Record({
                sequence: place.addedSequence,
                kind: 'places.added',
                thread: null,
                payload: JSON.stringify({ placeID: place.placeID }),
              }),
            ),
          ...(contents.records ?? []),
        ],
        extraSealedRecords: sealed,
        extraSQL: [
          ...buildV1PlaceSQL(contents.places, contents.removals),
          ...buildV1RuleSQL(rules),
        ],
      });

      const rulesImporter = v1Rules({
        v1ToolEffects: new Map(),
        arguments: new Map(),
        effects: new Map(),
        readTaskIDs: () => new Map(),
        readHostID: () => 'host-1',
      });

      return runImport(
        { ...files, targetPath, targetKeyFile },
        [v1Places(), rulesImporter],
        kernel.target,
      );
    },

    // Starts the imported store as nixie start does, and acts as you.
    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const store = opened.store;

      const started = await kernel.startImported(store, keyRing);

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      const host = started.host;

      onTestFinished(async () => {
        await host.stop({ graceMs: 0 });
      });

      const owner = host.actors.get('owner');

      invariant(owner !== undefined, 'the import kept an owner');

      const you = host.capability(owner, ['places.list', 'places.mark', 'kernel.forget']);

      const log = openEventLog({
        keyRing,
        ids: { uuid: () => crypto.randomUUID() },
        projections: [],
        inMemory: [],
      });

      return {
        list: async () => {
          const listed = await you.act('places.list', { detail: true });

          invariant(listed.kind === 'done', () => `no list: ${JSON.stringify(listed)}`);

          return listed.value.places;
        },
        mark: (place: string) => you.act('places.mark', { place }),
        readIsBlocked: async (site: string) => {
          asked.site = site;

          await you.act('places.list', {});

          return asked.answer !== null;
        },
        forget: (id: string) => you.act('kernel.forget', { subject: { type: 'places.place', id } }),
        forgetThread: (id: string) =>
          you.act('kernel.forget', { subject: { type: 'history.thread', id } }),

        // Every change to a v1 rule in the imported history, whole.
        readRuleChanges: () =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 100 });

            const found: unknown[] = [];

            for (const event of events.filter((one) =>
              one.kind.endsWith('rules.runtime_changed'),
            )) {
              const payload = await log.readPayload(tx, event.eventID);

              found.push({ ...event, payload });
            }

            return found;
          }),

        // Every event of the store, whole.
        readEvents: () =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 100 });

            const found = [];

            for (const event of events) {
              const payload = await log.readPayload(tx, event.eventID);

              found.push({ ...event, payload });
            }

            return found;
          }),

        // Whether each v1 record still opens in the imported history.
        readHistory: (sequences: readonly number[]) =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 100 });

            const found: string[] = [];

            for (const event of events.filter((one) => sequences.includes(one.seq))) {
              const payload = await log.readPayload(tx, event.eventID);

              found.push(payload.kind);
            }

            return found;
          }),
      };
    },
  };
}

test('it brings in what you marked known and what you blocked, under the keys that the started feature makes', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [
      { placeID: 'p-shop', shortID: 'aa1', addedSequence: 6, domain: 'shop.example' },
      {
        placeID: 'p-ads',
        shortID: 'bb2',
        addedSequence: 7,
        domain: 'ads.example',
        trust: 'blocked',
        addedBy: 'proposal',
      },
      {
        placeID: 'p-old',
        shortID: 'cc3',
        addedSequence: 8,
        domain: 'old.example',
        removedSequence: 9,
      },
      { placeID: 'p-sam', shortID: 'dd4', addedSequence: 20, kind: 'address', nameSequence: 21 },
      {
        placeID: 'p-robin',
        shortID: 'ee5',
        addedSequence: 22,
        kind: 'contact',
        origin: 'contact',
      },
      { placeID: 'p-gone', shortID: 'ff6', addedSequence: 23, kind: 'phone' },
    ],
    removals: ['p-gone'],
    sealed: [
      {
        record: buildV1Record({
          sequence: 20,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-sam"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"key":{"kind":"address","address":"sam@shop.example"},"name":"Sam"}',
      },
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'places.changed',
          thread: null,
          payload: '{"placeID":"p-sam"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"name":"Sam from the shop"}',
      },
      {
        record: buildV1Record({
          sequence: 22,
          kind: 'policy.contact_marked_known',
          thread: null,
          payload: '{"contactID":"p-robin"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: '{"destination":"+44 7700 900123","name":"Robin"}',
      },
      {
        record: buildV1Record({
          sequence: 23,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-gone"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000004',
        content: '{"key":{"kind":"phone","e164":"+447700900456"},"name":null}',
      },
    ],
    blocked: { sites: ['ads.example'], personal: ['spam@ads.example'] },
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const listed = await started.list();
  const marked = await started.mark('www.Shop.example');
  const isSubdomainBlocked = await started.readIsBlocked('cdn.ads.example');
  const isShopBlocked = await started.readIsBlocked('shop.example');

  expect({
    counts: outcome.manifest.counts,
    conversion: outcome.manifest.conversions['rules'],
    listed,
    marked,
    isSubdomainBlocked,
    isShopBlocked,
  }).toMatchObject({
    counts: { 'places.known': 3, 'places.blocked': 2, 'places.blockedByRuleAlone': 1 },
    conversion: { applied: [], pending: [], unrepresentable: [] },
    listed: [
      { placeID: 'p-shop', place: 'shop.example', level: 'known', addedBy: 'you', addedAtMs: 6000 },
      { placeID: 'p-ads', place: 'ads.example', level: 'blocked', addedBy: 'proposal' },
      { placeID: 'p-sam', place: 'sam@shop.example', level: 'known', name: 'Sam from the shop' },
      { placeID: 'p-robin', place: '+447700900123', level: 'known', name: 'Robin' },
      { place: 'spam@ads.example', level: 'blocked', name: null, addedBy: 'you' },
    ],
    marked: { kind: 'done', value: { placeID: 'p-shop', isNew: false } },
    isSubdomainBlocked: true,
    isShopBlocked: false,
  });
});

test('it erases the v1 records of a place, its removal included, once you forget the place', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [
      { placeID: 'p-sam', shortID: 'dd4', addedSequence: 20, kind: 'address' },
      { placeID: 'p-robin', shortID: 'ee5', addedSequence: 21, kind: 'address' },
    ],
    sealed: [
      {
        record: buildV1Record({
          sequence: 20,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-sam"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"key":{"kind":"address","address":"sam@shop.example"},"name":"Sam"}',
      },
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-robin"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"key":{"kind":"address","address":"robin@shop.example"},"name":null}',
      },
      {
        record: buildV1Record({ sequence: 22, kind: 'places.acted', thread: null, payload: '{}' }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: '{"placeID":"p-sam","shortID":"dd4"}',
      },
    ],
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const forgotten = await started.forget('p-sam');
  const history = await started.readHistory([20, 21, 22]);

  expect({ forgotten: forgotten.kind, history }).toStrictEqual({
    forgotten: 'done',
    history: ['erased', 'present', 'erased'],
  });
});

test('it leaves no words of a removed place or a chat handle in the history, and ties the records of a place that comes in to it', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [
      { placeID: 'p-shop', shortID: 'aa1', addedSequence: 6, domain: 'shop.example' },
      {
        placeID: 'p-old',
        shortID: 'cc3',
        addedSequence: 7,
        domain: 'old.example',
        removedSequence: 9,
      },
      { placeID: 'p-kim', shortID: 'dd4', addedSequence: 20, kind: 'address', removedSequence: 21 },
      { placeID: 'p-chat', shortID: 'gg7', addedSequence: 22, kind: 'handle' },
    ],
    removals: ['p-kim'],
    records: [
      buildV1Record({
        sequence: 6,
        kind: 'places.added',
        thread: null,
        payload: '{"placeID":"p-shop","kind":"site","domain":"shop.example","name":"The shop"}',
      }),
      buildV1Record({
        sequence: 7,
        kind: 'places.added',
        thread: null,
        payload: '{"placeID":"p-old","kind":"site","domain":"old.example","name":"Old barn"}',
      }),
      buildV1Record({
        sequence: 8,
        kind: 'places.changed',
        thread: null,
        payload: '{"placeID":"p-old","name":"Older barn"}',
      }),
      buildV1Record({
        sequence: 9,
        kind: 'places.removed',
        thread: null,
        payload: '{"placeID":"p-old"}',
      }),
    ],
    sealed: [
      {
        record: buildV1Record({
          sequence: 20,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-kim","shortID":"dd4","kind":"address"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"key":{"kind":"address","address":"kim@barn.example"},"name":"Kim Barn"}',
      },
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'places.removed',
          thread: null,
          payload: '{}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000002',
        content: '{"placeID":"p-kim"}',
      },
      {
        record: buildV1Record({
          sequence: 22,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-chat","shortID":"gg7","kind":"handle"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000003',
        content: '{"key":{"kind":"handle","channel":"chat","id":"robin-77"},"name":"Robin"}',
      },
    ],
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const events = await started.readEvents();

  const history = events.filter((event) => event.seq >= 6 && event.seq <= 22);

  expect(history).toMatchObject([
    {
      seq: 6,
      references: [{ role: 'copies', target: { type: 'places.place', id: 'p-shop' } }],
      payload: { payload: { payload: { domain: 'shop.example', name: 'The shop' } } },
    },
    {
      seq: 7,
      atMs: 7000,
      payload: { payload: { payload: { placeID: 'p-old', kind: 'site', isTextLeftOut: true } } },
    },
    { seq: 8, payload: { payload: { payload: { placeID: 'p-old', isTextLeftOut: true } } } },
    { seq: 9, payload: { payload: { payload: { placeID: 'p-old' } } } },
    { seq: 20, payload: { payload: { payload: { shortID: 'dd4', isTextLeftOut: true } } } },
    { seq: 21, payload: { payload: { fields: { placeID: 'p-kim' }, payload: {} } } },
    { seq: 22, payload: { payload: { payload: { shortID: 'gg7', isTextLeftOut: true } } } },
  ]);

  expect(JSON.stringify([events, outcome.manifest])).not.toMatch(/old\.example|barn|robin/iu);
  expect(outcome.manifest.excluded).toIncludeAllPartialMembers([{ table: 'records', rows: 4 }]);
});

test('it brings in every change to the block rules without the lists, in force or not, and says how many lost theirs', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [
      {
        placeID: 'p-ads',
        shortID: 'bb2',
        addedSequence: 6,
        domain: 'ads.example',
        trust: 'blocked',
      },
    ],
    records: [
      ctx.buildRuleChange(7, { ruleHash: 'SYNTH-hash-7', sentence: 'Never to `old.example`.' }),
      ctx.buildRuleChange(8, {
        ruleHash: 'SYNTH-hash-8',
        sentence: 'Never to `old.example` or `ads.example`.',
      }),
      ctx.buildRuleChange(9, {
        ruleHash: 'SYNTH-hash-9',
        sentence: 'Never to `ads.example`.',
        reason: 'Removed a place from the blocked rule',
      }),
      ctx.buildRuleChange(10, {
        ruleID: 'place-blocked-personal',
        ruleHash: 'SYNTH-hash-10',
        sentence: 'Never to `sam@old.example`.',
        reason: 'No more mail from sam@old.example',
      }),
      ctx.buildRuleChange(11, {
        ruleID: 'place-blocked-personal',
        ruleHash: null,
        sentence: null,
        reason: 'Removed a place from the blocked rule',
      }),
      ctx.buildRuleChange(12, {
        ruleID: 'quiet-evenings',
        ruleHash: 'hash-12',
        sentence: 'Ask before a call.',
        reason: 'Fewer calls',
      }),
    ],
    blocked: { sites: ['ads.example'], personal: [] },
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const changes = await started.readRuleChanges();

  const printed = JSON.stringify([changes, outcome.manifest]);

  expect(changes).toMatchObject([
    { seq: 7, atMs: 7000, payload: { payload: { payload: { isListLeftOut: true } } } },
    { seq: 8, payload: { payload: { payload: { isListLeftOut: true } } } },
    {
      seq: 9,
      payload: {
        payload: {
          payload: {
            changeID: 'c-9',
            ruleID: 'place-blocked',
            changedBy: 'owner',
            reason: 'Removed a place from the blocked rule',
          },
        },
      },
    },
    { seq: 10, payload: { payload: { payload: { isListLeftOut: true } } } },
    { seq: 11, payload: { payload: { payload: { ruleHash: null, sentence: null } } } },
    { seq: 12, payload: { payload: { payload: { sentence: 'Ask before a call.' } } } },
  ]);

  expect(printed).not.toMatch(/ads\.example|old\.example|SYNTH-hash/u);

  expect(outcome.manifest.excluded).toIncludeAllPartialMembers([
    { table: 'records', rows: 4 },
    { table: 'records', rows: 1 },
  ]);

  expect(outcome.manifest.unseen).toStrictEqual([
    {
      importer: 'places',
      what: 'blocked places in old conversations',
      detail: expect.stringContaining('Forgetting the conversation'),
    },
  ]);
});

test('it keeps a block when you forget the v1 thread that a record of the place is on', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [
      {
        placeID: 'p-ads',
        shortID: 'bb2',
        addedSequence: 20,
        domain: 'ads.example',
        trust: 'blocked',
      },
    ],
    sealed: [
      {
        record: buildV1Record({
          sequence: 21,
          kind: 'places.acted',
          thread: 'conversation',
          payload: '{}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"placeID":"p-ads","shortID":"bb2"}',
      },
    ],
    blocked: { sites: ['ads.example'], personal: [] },
  });

  invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

  const started = await ctx.startImported();
  const forgotten = await started.forgetThread('conversation');

  expect({
    forgotten: forgotten.kind,
    history: await started.readHistory([21]),
    isBlocked: await started.readIsBlocked('ads.example'),
  }).toStrictEqual({ forgotten: 'done', history: ['erased'], isBlocked: true });
});

test('it refuses the import for a block it can not bring in, and never says what the place is', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1({
    places: [{ placeID: 'p-chat', shortID: 'gg7', addedSequence: 20, kind: 'handle' }],
    sealed: [
      {
        record: buildV1Record({
          sequence: 20,
          kind: 'places.added',
          thread: null,
          payload: '{"placeID":"p-chat"}',
        }),
        keyID: 'a1a10000-0000-4000-8000-000000000001',
        content: '{"key":{"kind":"handle","channel":"chat","id":"robin-77"},"name":"Robin"}',
      },
    ],
    blocked: { sites: [], personal: ['chat:robin-77'] },
  });

  expect(outcome).toMatchObject({
    kind: 'refused',
    refusals: [{ code: 'place-block-unreadable', detail: expect.stringContaining('gg7') }],
  });

  expect(JSON.stringify(outcome)).not.toContain('robin-77');
});

test.each([
  { case: 'no rules table', sql: buildV1PlaceSQL([]), says: 'rules' },
  {
    case: 'a kind of place that v1 never wrote',
    sql: [
      ...buildV1PlaceSQL([
        {
          placeID: 'p-1',
          shortID: 'aa1',
          addedSequence: 6,
          kind: 'moon',
          name: 'sam@shop.example',
        },
      ]),
      ...buildV1RuleSQL(buildMockV1RuleSource()),
    ],
    says: 'kind',
  },
  {
    case: 'a change to a block rule that v1 never wrote',
    sql: buildV1RuleSQL(buildMockV1RuleSource()),
    records: [
      buildV1Record({
        sequence: 6,
        kind: 'rules.runtime_changed',
        thread: null,
        payload: '{"changeID":"c-1","ruleID":"place-blocked","sentence":["sam@shop.example"]}',
      }),
    ],
    says: 'sentence',
  },
])('it refuses a damaged source with $case', async (entry) => {
  const v1 = createV1TestSource({ records: entry.records ?? [], extraSQL: entry.sql });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Places().check(v1.source);

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail: expect.toSatisfy(
        (detail: string) => detail.includes(entry.says) && !detail.includes('sam@shop.example'),
      ),
    },
  ]);
});

test('it finds nothing to import in a v1 from before the directory', async () => {
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const refusals = await v1Places().check(v1.source);

  expect(refusals).toStrictEqual([]);
});
