import { expect, test } from 'bun:test';
import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import {
  buildMarket,
  buildSubjectsService,
  capabilityAllExcept,
  startTestHost,
} from '@heynixie/kernel/test-utils';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from './create-rules.ts';
import type { ConsentOptions } from './policy/types.ts';
import { ruleInputSchema } from './schema/rule-body-schema.ts';
import { buildMockCallerSource } from './test-utils/build-mock-caller-source.ts';
import { buildStubKeeper } from './test-utils/build-stub-keeper.ts';
import { buildTestFetch } from './test-utils/build-test-fetch.ts';
import { buildWalletFeature } from './test-utils/build-wallet-feature.ts';
import { startDeskHost } from './test-utils/start-desk-host.ts';
import type { RuleInput } from './types.ts';

interface NotebookTables {
  readonly notebook_notes: { note_id: string };
}

async function setupTest(tapLevels: ConsentOptions['tapLevels'] = 'none') {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('notebook_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const write = kit.operation({
    description: 'Writes a note.',
    input: z.object({ title: z.string(), body: z.string().optional() }),
    content: ['body'],
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Write the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const tag = kit.operation({
    description: 'Tags a note.',
    input: z.object({ title: z.string(), tag: z.string() }),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Tag the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  // Listing every operation reads even this unrelated description.
  const shareDescription = { reads: 0 };

  const share = kit.operation({
    get description() {
      shareDescription.reads += 1;

      return 'Shares a note.';
    },
    input: z.object({ title: z.string() }),
    output: z.object({ ok: z.boolean() }),
    effects: ['notebook.publish'],
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Share the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const notebook = kit.feature({
    operations: { 'notebook.write': write, 'notebook.tag': tag, 'notebook.share': share },
  });

  const devicesKit = defineFeature<NotebookTables>()({
    name: 'devices',
    subjects: {},
    migrations: [],
  });

  const issueSignInCode = devicesKit.operation({
    description: 'Issues the first sign-in code.',
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
    describe: () => ({ sentence: 'Issue a sign-in code.', fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  // the starter rules name every one of these, and a rule naming an effect no feature has asks
  const devices = devicesKit.feature({
    operations: {
      'devices.issue-operator-code': issueSignInCode,
      'devices.enrol': issueSignInCode,
    },
  });

  const moves = new Map<string, string>();

  const contacted: string[] = [];
  const web = buildTestFetch({ moves, contacted });

  // the hosts the test keeper lists as @known
  const knownHosts = new Set<string>();

  // the places the assistant is held to, or null for no limit
  const heldPlaces: { current: readonly string[] | null } = { current: null };

  // the notes of the rules that the app ships in this release
  const shippedNotes = new Set<string>();

  // what your zone reads as, or null when it can't be read
  const zone: { current: string | null; reads: number } = { current: 'UTC', reads: 0 };
  const cards = { reads: 0, ids: new Map<string, string>() };

  const ruling = createRules({
    callers: buildMockCallerSource({
      system: [{ name: 'host', actorID: 'host-command', words: 'a command typed on the host' }],
    }),
    readNamedUses: () => {
      cards.reads += 1;

      return Promise.resolve(
        Array.from(cards.ids, ([id, name]) => ({ subject: { type: 'wallet.card', id }, name })),
      );
    },
    isShippedNote: (note) => shippedNotes.has(note),
    readPlaceScope: () => Promise.resolve(heldPlaces.current),
    consent: {
      you: 'owner',
      widenByRule: [{ actorID: 'host-command', operations: ['devices.issue-operator-code'] }],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: [],
      tapLevels,
      isPresent: (presence, level) =>
        presence.evidence === 'every-time' || presence.evidence === level,
      questionLimitMs: 60_000,
    },
    placeLists: {
      '@known': (_wired, place) => {
        const held = knownHosts.has(place.id) ? { sinceSeq: 0 } : null;

        return Promise.resolve(held);
      },
    },
    readZone: () => {
      zone.reads += 1;

      return zone.current === null
        ? Promise.reject(new Error('the settings could not be read'))
        : Promise.resolve(zone.current);
    },
  });

  const wallet = buildWalletFeature({
    currency: 'USD',
    findRate: (from) => (from === 'EUR' ? 1.5 : null),
    paid: [],
  });

  // brings a stall for each one the owner opens, while the host runs
  const market = buildMarket();

  // A poll of a mailbox, which goes outside with no action behind it.
  const mail = defineFeature<object>()({ name: 'mail', subjects: {}, migrations: [] });

  const mailbox = mail.feature({
    operations: {},
    workers: [
      mail.worker({
        name: 'poll',
        everyMs: 60_000,
        reaches: () => [{ origin: 'https://mail.example' }],
        work: () => Promise.resolve(),
      }),
    ],
  });

  const features = [ruling.feature, notebook, devices, market, web, wallet, mailbox] as const;
  const services = [buildSubjectsService('tasks', ['run', 'job'])];

  const testHost = await startTestHost({
    features,
    services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'host-command', label: 'the host' },
      { id: 'sign-in', label: 'sign-in' },
    ],
    policy: ruling.policy,
    startMs: Date.UTC(2031, 2, 3),
  });

  const ownerOperations = [
    'kernel.activity',
    'kernel.answer',
    'kernel.forget',
    'kernel.questions',
    'kernel.status',
    'rules.change',
    'rules.list',
    'rules.list-effects',
    'rules.history',
    'rules.read-later-times',
    'rules.test',
    'market.open',
    'wallet.add-card',
    'wallet.save-page',
  ] as const;

  const you = { id: 'owner', label: 'you' };
  const owner = testHost.host.capability(you, ownerOperations);

  // Each of your actions comes with a tap from the last ten minutes.
  const tappingPage = testHost.host.capability(you, ownerOperations, { transport: 'push' });

  const ownerWithTap = {
    act: <Name extends 'rules.change' | 'kernel.forget'>(
      name: Name,
      input: Parameters<typeof tappingPage.act<Name>>[1],
    ) => tappingPage.act(name, input, { presence: { transport: 'push', evidence: 'recent' } }),
  };

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'notebook.write',
    'notebook.tag',
    'web.open',
    'wallet.pay',
  ]);

  const approveFirst = async () => {
    const open = await owner.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
    invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

    await owner.act('kernel.answer', {
      questionID: open.value[0].id,
      choice: 'approve',
      seenDescriptionVersion: open.value[0].description.version,
    });
  };

  // Has the assistant ask for a rule and approves it, and gives the rule's short ID.
  const writeAssistantRule = async (body: RuleInput) => {
    await assistant.act('rules.change', { kind: 'write', body });

    await approveFirst();

    const listed = await owner.act('rules.list', {});

    invariant(listed.kind === 'done' && listed.value[0] !== undefined, 'the rule is in force');

    return listed.value[0].rule;
  };

  return {
    zone,
    shareDescription,
    cards,
    shippedNotes,
    heldPlaces,
    knownHosts,
    addCard: async () => {
      const added = await owner.act('wallet.add-card', {});

      invariant(added.kind === 'done', `the card was not added: ${added.kind}`);

      return added.value.card;
    },
    readCardShortID: async (card: string) => {
      const shortID = await testHost.host.shortIDs.readShortID({ type: 'wallet.card', id: card });

      invariant(shortID !== null, 'a card has a short ID');

      return shortID;
    },
    addPage: async (total: string, currency: string) => {
      const saved = await owner.act('wallet.save-page', { host: 'seeds.example', total, currency });

      invariant(saved.kind === 'done', `the page was not saved: ${saved.kind}`);

      return saved.value.page;
    },

    // Rules like those a distribution starts with: what can be undone runs, and the host issues codes.
    writeBasicRules: async () => {
      await owner.act('rules.change', {
        kind: 'write',
        body: {
          name: 'undoable changes inside nixie',
          ruling: 'allow',
          impact: { undoable: true, destinations: 'none' },
        },
      });

      await owner.act('rules.change', {
        kind: 'write',
        body: {
          name: 'host-issued codes',
          ruling: 'allow',
          system: ['host'],
          effects: ['devices.issue-operator-code'],
        },
      });
    },
    openStall: async (name: string, words: readonly string[]) => {
      const opened = await owner.act('market.open', { name, words: [...words] });

      invariant(opened.kind === 'done', `the stall ${name} did not open`);
    },
    asAssistantInMarket: () =>
      capabilityAllExcept(
        testHost.host,
        { features, services },
        { id: 'assistant', label: 'the assistant' },
        [],
      ),

    // Approves the one open card with a stronger tap each time, and gives the first that goes through.
    readWeakestTap: async () => {
      const page = testHost.host.capability(
        { id: 'owner', label: 'you' },
        ['kernel.questions', 'kernel.answer'],
        { transport: 'push' },
      );

      const open = await page.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', 'the owner can list the questions');

      const [question] = open.value;

      invariant(question?.description.kind === 'drawn', 'the card has its description');

      const answer = {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      };

      for (const level of ['none', 'recent', 'every-time'] as const) {
        const pressed = await page.act('kernel.answer', answer, {
          once: 'press-1',
          ...(level === 'none' ? {} : { presence: { transport: 'push', evidence: level } }),
        });

        if (pressed.kind === 'done' && pressed.value.kind === 'answered') {
          return level;
        }
      }

      return null;
    },
    issueCodeAs: (actorID: string) =>
      testHost.host.capability({ id: actorID, label: actorID }, ['devices.issue-operator-code']),
    describeChange: (
      input: Parameters<(typeof ruling.feature.operations)['rules.change']['describe']>[0],
    ) =>
      testHost.read(ruling.feature, async (tx) => {
        const description = await ruling.feature.operations['rules.change'].describe(input, tx);

        return description;
      }),
    clock: testHost.clock,
    poll: async () => {
      await testHost.runWorker('mail.poll');

      const status = await owner.act('kernel.status', {});
      const asked = await owner.act('kernel.questions', { state: 'open' });

      invariant(status.kind === 'done' && asked.kind === 'done', 'the owner can read both');

      return { refused: status.value.refusedPlaces, questions: asked.value };
    },
    runLapses: () => testHost.runWorker('rules.rule-lapses'),
    operations: Object.keys(ruling.feature.operations),
    readLapses: () =>
      testHost.read(ruling.feature, (tx) =>
        tx.db.selectFrom('rules_lapses').select(['version']).execute(),
      ),
    owner,
    ownerWithTap,
    assistant,

    writeAssistantRule,

    // Writes a rule as the writer that the key names, retires it and has the other one restore it,
    // and gives the rule's short ID.
    writeRestoredRule: {
      nixie: async (body: RuleInput) => {
        const rule = await writeAssistantRule(body);

        await owner.act('rules.change', { kind: 'retire', rule, base: 1 });
        await owner.act('rules.change', { kind: 'restore', rule, base: 1 });

        return rule;
      },
      you: async (body: RuleInput) => {
        const written = await owner.act('rules.change', { kind: 'write', body });

        invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

        const rule = written.value.rule;

        await owner.act('rules.change', { kind: 'retire', rule, base: 1 });
        await assistant.act('rules.change', { kind: 'restore', rule, base: 1 });

        await approveFirst();

        return rule;
      },
    },

    // Who wrote the note of an active rule, as the page shows it.
    readNoteBy: async (rule: string) => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'the owner can list the rules');

      return listed.value.find((one) => one.rule === rule)?.words?.condition?.noteBy;
    },

    // The item ID of each active rule, the most recently changed first.
    readRuleItems: async () => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'the owner can list the rules');

      return listed.value.map((rule) => rule.item);
    },

    // Gives a new rule a second version with this body, as another release may have stored it.
    writeStoredBody: (item: string, body: JsonObject) =>
      testHost.write(ruling.feature, (tx) =>
        tx.append({
          kind: 'rules.rule-edited',
          subject: { type: 'rules.rule', id: item },
          clear: { versions: { change: 'edit', version: 2 } },

          payload: { body },
        }),
      ),

    // Runs a call, with how many reads the store ran for it.
    countReads: async <T>(run: () => Promise<T>) => {
      const statements = testHost.store.recordStatements();

      const result = await run();

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      return { result, reads: reads.length };
    },
    moves,
    contacted,
    readRulingPayloads: () => testHost.readKindPayloads('kernel.action-ruled'),
    notices: testHost.notices,
    deliverNotices: () => testHost.runWorker('kernel.due'),
    writeHostRule: (name: string, kind: 'allow' | 'ask' | 'deny', hosts: readonly string[]) =>
      owner.act('rules.change', {
        kind: 'write',
        body: {
          name,
          ruling: kind,
          effects: ['web.open'],
          impact: { destinations: [{ kind: 'host', in: [...hosts] }] },
        },
      }),
  };
}

test('it lists the effects a rule can match even when you cannot run the operation', async () => {
  const ctx = await setupTest();
  const before = await ctx.owner.act('rules.list-effects', {});

  invariant(before.kind === 'done', 'the effect list loaded');

  await ctx.openStall('stall', ['wave']);

  const after = await ctx.owner.act('rules.list-effects', {});

  invariant(after.kind === 'done', 'the effect list loaded after the stall opened');

  const wanted = new Set([
    'mail.poll',
    'notebook.publish',
    'notebook.share',
    'notebook.write',
    'stall.wave',
  ]);

  expect({
    previous: before.value.some((entry) => entry.effect === 'stall.wave'),
    current: after.value.filter((entry) => wanted.has(entry.effect)),
  }).toStrictEqual({
    previous: false,
    current: [
      { effect: 'mail.poll', operations: [] },
      { effect: 'notebook.publish', operations: ['notebook.share'] },
      { effect: 'notebook.write', operations: ['notebook.write'] },
      { effect: 'stall.wave', operations: ['stall.wave'] },
    ],
  });
});

test('it registers neither task grant operation', async () => {
  const ctx = await setupTest();

  expect(ctx.operations).not.toIncludeAnyMembers(['rules.grant', 'rules.take-back-grant']);
});

test('it refuses an action a deny rule matches, crediting the rule at its version', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect({ written: written.kind, result }).toStrictEqual({
    written: 'done',
    result: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: {
        text: 'the rule no notes refuses notebook.write',
        credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
        detail: { deniedBy: [{ rule: 'no notes' }] },
      },
    },
  });
});

test('it offers an hour, 18:00 and 08:00 for a card you put off, when the distribution sets no times', async () => {
  const ctx = await setupTest();
  const times = await ctx.owner.act('rules.read-later-times', {});

  expect(times).toMatchObject({
    kind: 'done',
    value: { afterMinutes: 60, eveningAt: '18:00', morningAt: '08:00' },
  });
});

test('it lists each rule with the item ID a ruling credits it by', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const refused = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  invariant(refused.kind === 'denied');

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ item: refused.reason.credits[0]?.item.id }],
  });
});

test('it asks under a stored allow rule with a field it does not know, which may have narrowed the rule', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const [item = ''] = await ctx.readRuleItems();

  await ctx.writeStoredBody(item, {
    name: 'notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    onlyFrom: ['the greenhouse'],
  });

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  invariant(asked.kind === 'asked', `the action ended ${asked.kind}`);

  expect(asked.reason).toStrictEqual({
    text: expect.stringMatching(
      /^the rule rul_\w+ can't be read, so it may decide notebook\.write$/u,
    ),
    credits: [{ item: { type: 'rules.rule', id: item }, version: 2 }],
    detail: { answerTakes: 'none' },
  });
});

test('it stops asking about every action once you forget a rule it could not read', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'links', ruling: 'allow', effects: ['notebook.tag'] },
  });

  const [item = ''] = await ctx.readRuleItems();

  await ctx.writeStoredBody(item, {
    name: 'links',
    ruling: 'allow',
    effects: ['notebook.tag'],
    onlyFrom: ['the greenhouse'],
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  await ctx.owner.act('kernel.forget', { subject: { type: 'rules.rule', id: item } });

  const written = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(written).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { ok: true },
    changed: '',
  });
});

test.each(['deny', 'ask', 'allow'] as const)(
  'it takes a tap before you forget a rule with the ruling %s',
  async (ruling) => {
    const ctx = await setupTest({});

    await ctx.ownerWithTap.act('rules.change', {
      kind: 'write',
      body: { name: 'no notes', ruling, effects: ['notebook.write'] },
    });

    const [item = ''] = await ctx.readRuleItems();

    const forget = { subject: { type: 'rules.rule', id: item } };

    const untapped = await ctx.owner.act('kernel.forget', forget);
    const kept = await ctx.readRuleItems();
    const tapped = await ctx.ownerWithTap.act('kernel.forget', forget);

    expect({ untapped, kept, tapped: tapped.kind }).toStrictEqual({
      untapped: {
        kind: 'denied',
        actionID: expect.any(String),
        canRetry: true,
        reason: {
          text: 'it needs a recent passkey tap',
          credits: [],
          detail: { level: 'recent' },
        },
      },
      kept: [item],
      tapped: 'done',
    });
  },
);

test('it takes a tap before you forget a rule it could not read, which then goes', async () => {
  const ctx = await setupTest({});

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const [item = ''] = await ctx.readRuleItems();

  await ctx.writeStoredBody(item, { name: 'no notes', ruling: 'deny', onlyFrom: ['the shed'] });

  const forget = { subject: { type: 'rules.rule', id: item } };

  const untapped = await ctx.owner.act('kernel.forget', forget);
  const tapped = await ctx.ownerWithTap.act('kernel.forget', forget);
  const left = await ctx.readRuleItems();

  expect({ untapped: untapped.kind, tapped: tapped.kind, left }).toStrictEqual({
    untapped: 'denied',
    tapped: 'done',
    left: [],
  });
});

test('it takes a tap before you forget a rule you retired', async () => {
  const ctx = await setupTest({});

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done', `the deny was not written: ${written.kind}`);

  const [item = ''] = await ctx.readRuleItems();

  await ctx.ownerWithTap.act('rules.change', { kind: 'retire', rule: written.value.rule, base: 1 });

  const forget = { subject: { type: 'rules.rule', id: item } };

  const untapped = await ctx.owner.act('kernel.forget', forget);
  const tapped = await ctx.ownerWithTap.act('kernel.forget', forget);

  expect([untapped.kind, tapped.kind]).toStrictEqual(['denied', 'done']);
});

test.each([['has(args.title)'], ['"title" in args'], ['size(args) > 0'], ['args.size() > 0']])(
  'it asks when a deny tests with %s for an argument it may not read',
  async (condition) => {
    const ctx = await setupTest();

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: { name: 'tags', ruling: 'allow', effects: ['notebook.tag'] },
    });

    const written = await ctx.owner.act('rules.change', {
      kind: 'write',
      body: {
        name: 'no titles',
        ruling: 'deny',
        effects: ['notebook.tag'],
        condition,
        note: 'never tag by title',
      },
    });

    const tagged = await ctx.assistant.act('notebook.tag', { title: 'ferns', tag: 'green' });

    expect([written.kind, tagged.kind]).toStrictEqual(['done', 'asked']);
  },
);

test('it lists and weighs 4 rules, one of them damaged, in as many reads as 1', async () => {
  const ctx = await setupTest();

  const writeRule = (name: string) =>
    ctx.owner.act('rules.change', {
      kind: 'write',
      body: { name, ruling: 'allow', effects: ['notebook.write'] },
    });

  await writeRule('rule a');

  const oneRuled = await ctx.countReads(() =>
    ctx.assistant.act('notebook.write', { title: 'groceries' }),
  );

  const oneListed = await ctx.countReads(() => ctx.owner.act('rules.list', {}));

  for (const name of ['rule b', 'rule c', 'rule d']) {
    ctx.clock.advance(1000);

    await writeRule(name);
  }

  const fourRuled = await ctx.countReads(() =>
    ctx.assistant.act('notebook.write', { title: 'groceries' }),
  );

  const items = await ctx.readRuleItems();

  ctx.clock.advance(1000);

  await ctx.writeStoredBody(items[2] ?? '', { name: 7 });

  const fourListed = await ctx.countReads(() => ctx.owner.act('rules.list', {}));
  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  const listed = fourListed.result;

  invariant(listed.kind === 'done', 'the owner can list the rules');

  expect(listed.value.map((rule) => [rule.body?.name ?? null, rule.issues])).toStrictEqual([
    [null, [expect.stringMatching(/^it can't be read \([^]+\), so every action asks$/u)]],
    ['rule d', []],
    ['rule c', []],
    ['rule a', []],
  ]);

  expect(listed.sources).toStrictEqual(
    listed.value.map((rule) => ({ type: 'rules.rule', id: rule.item })),
  );

  expect([oneRuled.result.kind, fourRuled.result.kind, asked.kind]).toStrictEqual([
    'done',
    'done',
    'asked',
  ]);

  expect({ ruled: fourRuled.reads, listed: fourListed.reads }).toStrictEqual({
    ruled: oneRuled.reads,
    listed: oneListed.reads,
  });
});

test('it credits the version of a rule in force after an edit', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'], note: 'Not today.' },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: {
      text: 'the rule no notes refuses notebook.write (Not today.)',
      credits: [{ version: 2 }],
    },
  });
});

test('it runs an action an allow rule covers', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { ok: true },
    sources: [],
    changed: '',
  });
});

test('it asks about an action no rule allows', async () => {
  const ctx = await setupTest();
  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result.kind).toBe('asked');
});

test('it runs an action an allow covers past a deny that names only an absent effect', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { ok: true },
    sources: [],
    changed: '',
  });
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it lets the host issue a code past a rule that says %s and names only an absent effect',
  async (ruling) => {
    const ctx = await setupTest();

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: {
        name: 'host codes',
        ruling: 'allow',
        system: ['host'],
        effects: ['devices.issue-operator-code'],
      },
    });

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
    });

    const result = await ctx.issueCodeAs('host-command').act('devices.issue-operator-code', {});

    expect(result).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: { ok: true },
      sources: [],
      changed: '',
    });
  },
);

test('it refuses the host a code when a deny names that code beside an absent effect', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'host codes',
      ruling: 'allow',
      system: ['host'],
      effects: ['devices.issue-operator-code'],
    },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'no codes',
      ruling: 'deny',
      effects: ['garden.water', 'devices.issue-operator-code'],
    },
  });

  const result = await ctx.issueCodeAs('host-command').act('devices.issue-operator-code', {});

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: {
      text: 'the rule no codes refuses devices.issue-operator-code',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      detail: { deniedBy: [{ rule: 'no codes' }] },
    },
  });
});

test('it flags a deny of a tool no server brings yet, and refuses the first use of the tool once one does', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no waving', ruling: 'deny', effects: ['stall.wave'] },
  });

  const listedBefore = await ctx.owner.act('rules.list', {});

  await ctx.openStall('stall', ['wave']);

  const waved = await ctx.asAssistantInMarket().actByName('stall.wave', {});
  const listed = await ctx.owner.act('rules.list', {});

  invariant(listedBefore.kind === 'done' && listed.kind === 'done', 'the owner can list the rules');

  expect({
    before: listedBefore.value.map((rule) => rule.issues),
    waved,
    after: listed.value.map((rule) => rule.issues),
  }).toStrictEqual({
    before: [
      [
        'it names stall.wave, which no installed feature has, so that name matches no action until a feature that has it is installed',
      ],
    ],
    waved: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: {
        text: 'the rule no waving refuses stall.wave',
        credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
        detail: { deniedBy: [{ rule: 'no waving' }] },
      },
    },
    after: [[]],
  });
});

test.each([
  { takes: 'none', tapLevels: 'none', act: 'widen' },
  { takes: 'none', tapLevels: {}, act: 'write' },
  { takes: 'recent', tapLevels: {}, act: 'widen' },
  { takes: 'none', tapLevels: { 'rules.change': 'none' }, act: 'widen' },
  { takes: 'every-time', tapLevels: { 'rules.change': 'every-time' }, act: 'widen' },
  { takes: 'recent', tapLevels: { 'notebook.write': 'recent' }, act: 'write' },
  { takes: 'every-time', tapLevels: { 'notebook.write': 'every-time' }, act: 'write' },
] as const)(
  'it names $takes on the card as the weakest tap that approves a $act under $tapLevels',
  async (row) => {
    const ctx = await setupTest(row.tapLevels);

    const asked =
      row.act === 'write'
        ? await ctx.assistant.act('notebook.write', { title: 'groceries' })
        : await ctx.assistant.act('rules.change', {
            kind: 'write',
            body: { name: 'all notes', ruling: 'allow', effects: ['notebook.write'] },
          });

    invariant(asked.kind === 'asked', `the action ended ${asked.kind}`);

    const weakest = await ctx.readWeakestTap();

    // A card that no rule raised also says so, and offers the rule that would allow the action.
    const rest =
      row.act === 'write'
        ? {
            held: { by: 'no-rule', effects: ['notebook.write'] },
            always: {
              name: 'always notebook.write',
              ruling: 'allow',
              effects: ['notebook.write'],
              agents: ['agent-aster'],
              checks: [{ arg: 'title', op: 'eq', value: 'groceries' }],
              impact: { destinations: 'none' },
            },
            alwaysWords:
              '**Allow** `notebook.write` when it reaches no place outside nixie, the agent is `Aster` and `title` is `groceries`.',
          }
        : {};

    expect([asked.reason?.detail, weakest]).toStrictEqual([
      { answerTakes: row.takes, ...rest },
      row.takes,
    ]);
  },
);

test("it asks when a condition reads your local time and your zone can't be read", async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'notes by day',
      ruling: 'deny',
      effects: ['notebook.write'],
      condition: 'now.getHours() > 21',
      note: 'late at night',
    },
  });

  ctx.zone.current = null;

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  invariant(asked.kind === 'asked', `the action ended ${asked.kind}`);

  expect(asked.reason).toStrictEqual({
    text: "the rule notes by day may decide notebook.write, and can't be checked (late at night)",
    credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
    detail: {
      answerTakes: 'none',
      conditionErrors: [{ rule: 'notes by day', ruling: 'deny', code: 'evaluation_failed' }],
      held: { by: 'condition-error', rule: 'notes by day', effects: ['notebook.write'] },
    },
  });
});

test('it reads your zone only for an action that a rule with a condition may judge', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  const readsBefore = ctx.zone.reads;

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'notes by day',
      ruling: 'deny',
      effects: ['notebook.write'],
      condition: 'now.getHours() > 21',
      note: 'late at night',
    },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const readsForWords = ctx.zone.reads;

  await ctx.owner.act('rules.history', { rule: written.value.rule });

  const readsForYou = ctx.zone.reads - readsForWords;

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect([readsBefore, readsForYou, ctx.zone.reads > 0]).toStrictEqual([0, 0, true]);
});

test('it lists a rule that names an unknown effect with its issue', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'rules.rule', id: expect.any(String) }],
    value: [
      {
        rule: expect.stringMatching(/^rul_/u),
        item: expect.any(String),
        version: 1,
        state: 'active',
        atMs: expect.any(Number),
        body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
        issues: [
          'it names wallet.purchase, which no installed feature has, so that name matches no action until a feature that has it is installed',
        ],
        words: { words: '**Deny** `wallet.purchase`.' },
        mandateID: null,
      },
    ],
  });
});

test('it lists a rule you retired with the issue of the unknown effect it names', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  await ctx.owner.act('rules.change', {
    kind: 'retire',
    rule: written.value.rule,
    base: written.value.version,
  });

  const listed = await ctx.owner.act('rules.list', { state: 'retired' });

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'rules.rule', id: expect.any(String) }],
    value: [
      {
        rule: written.value.rule,
        item: expect.any(String),
        version: 1,
        state: 'retired',
        atMs: expect.any(Number),
        body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
        issues: [
          'it names wallet.purchase, which no installed feature has, so that name matches no action until a feature that has it is installed',
        ],
        words: { words: '**Deny** `wallet.purchase`.' },
        mandateID: null,
      },
    ],
  });
});

test('it stops matching an allow rule once it expires', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'notes for now',
      ruling: 'allow',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  const before = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  ctx.clock.advance(1000);

  const after = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect([before.kind, after.kind]).toStrictEqual(['done', 'asked']);
});

test('it asks before the assistant writes an allow rule, even under a rule that allows everything', async () => {
  const ctx = await setupTest();

  const everything = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'everything', ruling: 'allow', effects: ['*.*'] },
  });

  invariant(everything.kind === 'done', 'the user writes the rule');

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  invariant(listed.kind === 'done', 'the user lists the rules');

  expect({ result: result.kind, rules: listed.value.map((rule) => rule.rule) }).toStrictEqual({
    result: 'asked',
    rules: [everything.value.rule],
  });
});

test('it lets a rule you approved lift the question, as a rule you wrote does', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'rules', ruling: 'allow', impact: { widensAccess: true } },
  });

  invariant(proposed.kind === 'asked', `the rule write ended ${proposed.kind}`);

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  await ctx.readWeakestTap();

  await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  const next = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  expect(next.kind).toBe('done');
});

test('it refuses an edit against a version that is no longer the latest', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const stale = await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { code: 'stale' } });
});

test("it refuses the assistant's change from an old version, with no card and the version it has now", async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const rule = written.value.rule;

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const proposed = await ctx.assistant.act('rules.change', {
    kind: 'edit',
    rule,
    base: 1,
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({ proposed, open }).toMatchObject({
    proposed: { kind: 'refused', refusal: { code: 'stale', current: 2 } },
    open: { kind: 'done', value: [] },
  });
});

test("it closes the assistant's card about a rule once you change that rule, and leaves a card about another", async () => {
  const ctx = await setupTest();

  const writeRule = async (name: string) => {
    const written = await ctx.owner.act('rules.change', {
      kind: 'write',
      body: { name, ruling: 'ask', effects: ['notebook.write'] },
    });

    invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

    return written.value.rule;
  };

  const changed = await writeRule('notes');
  const other = await writeRule('more notes');

  await ctx.assistant.act('rules.change', { kind: 'retire', rule: changed, base: 1 });
  await ctx.assistant.act('rules.change', { kind: 'retire', rule: other, base: 1 });
  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: changed,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.publish'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done', 'you can list the questions');

  expect(
    open.value.map((card) => card.description.kind === 'drawn' && card.description.value.sentence),
  ).toIncludeSameMembers([
    'Retire this rule: Ask before notebook.write.',
    'Write the note groceries.',
  ]);
});

test('it writes your rule without listing other operations', async () => {
  const ctx = await setupTest();

  const before = ctx.shareDescription.reads;

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'note review', ruling: 'ask', effects: ['notebook.write'] },
  });

  expect({ written, reads: ctx.shareDescription.reads - before }).toStrictEqual({
    written: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [{ type: 'rules.rule', id: expect.any(String) }],
      value: { rule: expect.stringMatching(/^rul_/u), version: 1 },
      changed: 'write\nnote review\nask\nnotebook.write',
    },
    reads: 0,
  });
});

test('it describes a plain rule without reading the time zone or names', async () => {
  const ctx = await setupTest();

  const description = await ctx.describeChange({
    kind: 'write',
    body: { name: 'note review', ruling: 'ask', effects: ['notebook.write'] },
  });

  expect({
    description,
    zone: ctx.zone.reads,
    names: ctx.cards.reads,
  }).toStrictEqual({
    description: {
      sentence: 'Add this rule: Ask before notebook.write.',
      fields: [{ label: 'Name', value: '"note review"' }],
      approveLabel: 'Apply the rule change',
    },
    zone: 0,
    names: 0,
  });
});

test('it shows the local expiry and named exception even when an edit removes both', async () => {
  const ctx = await setupTest();

  ctx.zone.current = 'Asia/Tokyo';

  const card = await ctx.addCard();

  ctx.cards.ids.set(card, 'Travel');

  const shortID = await ctx.readCardShortID(card);

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'expenses',
      ruling: 'allow',
      effects: ['wallet.pay'],
      except: [{ uses: [{ type: 'wallet.card', in: [shortID] }] }],
      expiresAtMs: Date.UTC(2032, 2, 3, 1),
    },
  });

  invariant(written.kind === 'done', 'the owner wrote the rule');

  const description = await ctx.describeChange({
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'expenses', ruling: 'ask', effects: ['wallet.pay'] },
  });

  expect(description).toStrictEqual({
    sentence: 'Change this rule to: Ask before wallet.pay.',
    fields: [
      { label: 'Name', value: '"expenses"' },
      {
        label: 'Before',
        value:
          'Allow wallet.pay, until 2032-03-03T10:00:00+09:00, except when it uses wallet.card Travel.',
      },
      { label: 'After', value: 'Ask before wallet.pay.' },
    ],
    approveLabel: 'Apply the rule change',
  });
});

test('it shows a named item on a new rule', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();

  ctx.cards.ids.set(card, 'Travel');

  const shortID = await ctx.readCardShortID(card);

  const description = await ctx.describeChange({
    kind: 'write',
    body: {
      name: 'expenses',
      ruling: 'deny',
      effects: ['wallet.pay'],
      uses: [{ type: 'wallet.card', in: [shortID] }],
    },
  });

  expect(description).toStrictEqual({
    sentence: 'Add this rule: Deny wallet.pay when it uses wallet.card Travel.',
    fields: [{ label: 'Name', value: '"expenses"' }],
    approveLabel: 'Apply the rule change',
  });
});

test.each<{ body: Pick<RuleInput, 'ruling' | 'uses' | 'except'>; words: string }>([
  {
    body: {
      ruling: 'allow',
      uses: [{ type: 'wallet.card' }, { type: 'wallet.card', in: ['crd_2'] }],
    },
    words: 'Allow wallet.pay when it uses any wallet.card.',
  },
  {
    body: {
      ruling: 'deny',
      except: [{ uses: [{ type: 'wallet.card' }, { type: 'wallet.card', in: ['crd_2'] }] }],
    },
    words: 'Deny wallet.pay, except when it uses any wallet.card.',
  },
])('it skips names for $words', async (row) => {
  const ctx = await setupTest();

  const description = await ctx.describeChange({
    kind: 'write',
    body: { name: 'expenses', effects: ['wallet.pay'], ...row.body },
  });

  expect({ description, reads: ctx.cards.reads }).toStrictEqual({
    description: {
      sentence: `Add this rule: ${row.words}`,
      fields: [{ label: 'Name', value: '"expenses"' }],
      approveLabel: 'Apply the rule change',
    },
    reads: 0,
  });
});

test('it shows the whole rule on a card, before and after an edit', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], note: 'for now' },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const description = await ctx.describeChange({
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: {
      name: 'late notes',
      ruling: 'deny',
      effects: ['notebook.write'],
      condition: 'now.getHours("UTC") > 21',
      note: 'late at night',
    },
  });

  expect(description).toStrictEqual({
    sentence: 'Change this rule to: Deny notebook.write, when its condition holds.',
    fields: [
      { label: 'Name', value: '"notes"' },
      { label: 'Before', value: 'Ask before notebook.write.' },
      { label: 'Before note by you', value: 'for now' },
      { label: 'New name', value: '"late notes"' },
      { label: 'After', value: 'Deny notebook.write, when its condition holds.' },
      { label: 'After condition', value: 'the hour in UTC is after 21' },
      { label: 'After condition as written', value: 'now.getHours("UTC") > 21' },
      { label: 'After note by nixie', value: 'late at night' },
    ],
    approveLabel: 'Apply the rule change',
  });
});

test.each([
  { title: "nixie's as nixie's on the page once you restore", writer: 'nixie' },
  { title: 'yours as yours on the page once nixie restores', writer: 'you' },
] as const)('it keeps a note of $title the rule', async (row) => {
  const ctx = await setupTest();

  const rule = await ctx.writeRestoredRule[row.writer]({
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  });

  const noteBy = await ctx.readNoteBy(rule);

  expect(noteBy).toBe(row.writer);
});

test.each([
  { title: "nixie's as nixie's on a card once you restore", writer: 'nixie' },
  { title: 'yours as yours on a card once nixie restores', writer: 'you' },
] as const)('it keeps a note of $title the rule', async (row) => {
  const ctx = await setupTest();

  const rule = await ctx.writeRestoredRule[row.writer]({
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  });

  const card = await ctx.describeChange({ kind: 'retire', rule, base: 1 });

  expect(card.fields.at(-1)).toStrictEqual({
    label: `Rule note by ${row.writer}`,
    value: 'by day',
  });
});

test.each([
  { title: "keeps a note of nixie's as nixie's when you edit", note: 'by day', writer: 'nixie' },
  { title: 'gives a note as yours once you change it with', note: 'at noon', writer: 'you' },
] as const)('it $title the rest of the rule', async (row) => {
  const ctx = await setupTest();

  const body: RuleInput = {
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  };

  const rule = await ctx.writeAssistantRule(body);

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule,
    base: 1,
    body: { ...body, ruling: 'deny', note: row.note },
  });

  const noteBy = await ctx.readNoteBy(rule);

  expect(noteBy).toBe(row.writer);
});

test("it gives the note of a rule that the app shipped in your name as nixie's", async () => {
  const ctx = await setupTest();

  ctx.shippedNotes.add('A block holds.');

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'blocked', ruling: 'deny', effects: ['web.open'], note: 'A block holds.' },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const card = await ctx.describeChange({ kind: 'retire', rule: written.value.rule, base: 1 });

  expect(card.fields.at(-1)).toStrictEqual({
    label: 'Rule note by nixie',
    value: 'A block holds.',
  });
});

test("it keeps the note of a shipped rule nixie's once a later release words it another way", async () => {
  const ctx = await setupTest();

  ctx.shippedNotes.add('A block holds.');

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'blocked', ruling: 'deny', effects: ['web.open'], note: 'A block holds.' },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  ctx.shippedNotes.clear();

  const card = await ctx.describeChange({ kind: 'retire', rule: written.value.rule, base: 1 });

  expect(card.fields.at(-1)).toStrictEqual({
    label: 'Rule note by nixie',
    value: 'A block holds.',
  });
});

test("it gives a shipped note as nixie's on a rule stored before nixie marked who wrote it", async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'blocked', ruling: 'deny', effects: ['web.open'], note: 'A block holds.' },
  });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  ctx.shippedNotes.add('A block holds.');

  const card = await ctx.describeChange({ kind: 'retire', rule: written.value.rule, base: 1 });

  expect(card.fields.at(-1)).toStrictEqual({
    label: 'Rule note by nixie',
    value: 'A block holds.',
  });
});

test.each([
  { title: "keeps a shipped note as nixie's when you edit", note: 'By day.', writer: 'nixie' },
  {
    title: 'gives a shipped note as yours once you change it with',
    note: 'At noon.',
    writer: 'you',
  },
] as const)('it $title the rest of the rule', async (row) => {
  const ctx = await setupTest();

  ctx.shippedNotes.add('By day.');

  const body: RuleInput = {
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'By day.',
  };

  const written = await ctx.owner.act('rules.change', { kind: 'write', body });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const rule = written.value.rule;

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule,
    base: 1,
    body: { ...body, ruling: 'deny', note: row.note },
  });

  ctx.shippedNotes.clear();

  const noteBy = await ctx.readNoteBy(rule);

  expect(noteBy).toBe(row.writer);
});

test('it says on the card of an edit that a note it leaves alone is still yours', async () => {
  const ctx = await setupTest();

  const body: RuleInput = {
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  };

  const written = await ctx.owner.act('rules.change', { kind: 'write', body });

  invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

  const card = await ctx.describeChange({
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { ...body, ruling: 'deny' },
  });

  expect(card.fields.filter((field) => field.label.includes('note'))).toStrictEqual([
    { label: 'Before note by you', value: 'by day' },
    { label: 'After note by you', value: 'by day' },
  ]);
});

test("it tests a draft of yours that keeps a note of nixie's as nixie's", async () => {
  const ctx = await setupTest();

  const body: RuleInput = {
    name: 'notes by day',
    ruling: 'ask',
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 6',
    note: 'by day',
  };

  const rule = await ctx.writeAssistantRule(body);

  const tested = await ctx.owner.act('rules.test', {
    draft: { rule, body: { ...body, ruling: 'deny' } },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { draft: { words: { condition: { note: 'by day', noteBy: 'nixie' } } } },
  });
});

test('it refuses a rule whose condition fails the check, before it is written', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'evenings',
      ruling: 'ask',
      condition: 'now.getHours("Nowhere/Land") > 17',
      note: 'Ask in the evening.',
    },
  });

  expect(result).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['body', 'condition'] }],
  });
});

test('it keeps every version of a rule in its history, oldest first', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const history = await ctx.owner.act('rules.history', { rule: written.value.rule });

  expect(history).toMatchObject({
    kind: 'done',
    value: [
      { version: 1, actorID: 'owner', body: { name: 'notes', ruling: 'ask' } },
      { version: 2, actorID: 'owner', body: { name: 'notes', ruling: 'deny' } },
    ],
  });
});

test('it records one lapse for an ask rule once it expires, however many rounds the worker runs', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask for now',
      ruling: 'ask',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  ctx.clock.advance(1000);

  await ctx.runLapses();
  await ctx.runLapses();

  const lapses = await ctx.readLapses();
  const listed = await ctx.owner.act('rules.list', {});

  expect({ lapses, listed }).toMatchObject({
    lapses: [{ version: 1 }],
    listed: { kind: 'done', value: [{ version: 1, state: 'active' }] },
  });
});

test('it records no lapse for a rule that has not expired', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask for now',
      ruling: 'ask',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  await ctx.runLapses();

  const lapses = await ctx.readLapses();

  expect(lapses).toStrictEqual([]);
});

test('it offers with a question the always-allow rule that pins every argument but the free text', async () => {
  const ctx = await setupTest();
  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked', 'no rule allows the write');

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['notebook.write'] },
    always: {
      name: 'always notebook.write',
      ruling: 'allow',
      effects: ['notebook.write'],
      agents: ['agent-aster'],
      checks: [{ arg: 'title', op: 'eq', value: 'groceries' }],
      impact: { destinations: 'none' },
    },
    alwaysWords:
      '**Allow** `notebook.write` when it reaches no place outside nixie, the agent is `Aster` and `title` is `groceries`.',
  });
});

test('it offers no always-allow rule for an operation that marks no free text', async () => {
  const ctx = await setupTest();
  const asked = await ctx.assistant.act('notebook.tag', { title: 'groceries', tag: 'home' });

  invariant(asked.kind === 'asked', 'no rule allows the tag');

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['notebook.tag'] },
  });
});

test('it tells the assistant which allow rule could not check its condition, and still offers a rule', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'spring notes',
      ruling: 'allow',
      effects: ['notebook.write'],
      condition: "args.season == 'spring'",
      note: 'Only spring notes.',
    },
  });

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked', 'the only rule could not check its condition');

  expect(asked.reason).toMatchObject({
    credits: [],
    detail: {
      always: { name: 'always notebook.write' },
      conditionErrors: [
        { rule: 'spring notes', ruling: 'allow', code: 'no_such_key', missing: 'season' },
      ],
    },
  });
});

test('it lets the offered rule allow the same action and ask about another', async () => {
  const ctx = await setupTest();
  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked', 'no rule allows the write');

  const offer = z.object({ always: ruleInputSchema }).parse(asked.reason?.detail);

  await ctx.owner.act('rules.change', { kind: 'write', body: offer.always });

  const same = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'bread' });
  const other = await ctx.assistant.act('notebook.write', { title: 'chores', body: 'bread' });

  expect([same.kind, other.kind]).toStrictEqual(['done', 'asked']);
});

test('it offers no rule when an ask rule raised the question, and names that rule as the hold', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'ask first', ruling: 'ask', effects: ['notebook.write'] },
  });

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked', 'the ask rule asks');

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'ask-rule', rule: 'ask first', effects: ['notebook.write'] },
  });
});

test('it knows the effect of an operation a feature brought after the rules were bound', async () => {
  const ctx = await setupTest();

  await ctx.openStall('stall', ['wave']);

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'waving', ruling: 'allow', effects: ['stall.wave'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  invariant(listed.kind === 'done', 'the owner can list the rules');

  expect(listed.value.map((rule) => rule.issues)).toStrictEqual([[]]);
});

test('it lets a rule allow an operation a feature brought after the rules were bound', async () => {
  const ctx = await setupTest();

  await ctx.openStall('stall', ['wave']);

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'waving', ruling: 'allow', effects: ['stall.wave'] },
  });

  const waved = await ctx.asAssistantInMarket().actByName('stall.wave', {});

  expect(waved.kind).toBe('done');
});

test("it refuses a rule for the worker of a connected server's tools, which have none", async () => {
  const ctx = await setupTest();

  await ctx.openStall('stall', ['wave']);

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no stall work', ruling: 'deny', system: ['system/stall'] },
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { code: 'unknown_caller' } });
});

test('it takes no tap to refuse an edit that only puts the agents of a rule in another order', async () => {
  const aster = {
    subject: { type: 'desk.agent', id: 'agent-aster' },
    actorID: 'assistant',
    name: 'Aster',
    state: 'active' as const,
  };

  const tern = {
    subject: { type: 'desk.agent', id: 'agent-tern' },
    actorID: 'tern',
    name: 'Tern',
    state: 'active' as const,
  };

  const desk = await startDeskHost({
    consent: { tapLevels: {} },
    callers: buildMockCallerSource({
      listAgents: () => Promise.resolve([aster, tern]),
    }),
  });

  const written = await desk.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no runs', ruling: 'deny', agents: ['agent-aster', 'agent-tern'] },
  });

  invariant(written.kind === 'done', 'a new deny needs no tap');

  const edited = await desk.you.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: written.value.version,
    body: { name: 'no runs', ruling: 'deny', agents: ['agent-tern', 'agent-aster'] },
  });

  expect(edited).toMatchObject({ kind: 'refused', refusal: { code: 'unchanged' } });
});

test('it takes a tap to loosen a rule in an edit that also puts its agents in another order', async () => {
  const aster = {
    subject: { type: 'desk.agent', id: 'agent-aster' },
    actorID: 'assistant',
    name: 'Aster',
    state: 'active' as const,
  };

  const tern = {
    subject: { type: 'desk.agent', id: 'agent-tern' },
    actorID: 'tern',
    name: 'Tern',
    state: 'active' as const,
  };

  const desk = await startDeskHost({
    consent: { tapLevels: {} },
    callers: buildMockCallerSource({
      listAgents: () => Promise.resolve([aster, tern]),
    }),
  });

  const written = await desk.you.act('rules.change', {
    kind: 'write',
    body: { name: 'no runs', ruling: 'deny', agents: ['agent-aster', 'agent-tern'] },
  });

  invariant(written.kind === 'done', 'a new deny needs no tap');

  const loosen = {
    kind: 'edit' as const,
    rule: written.value.rule,
    base: written.value.version,
    body: { name: 'no runs', ruling: 'allow' as const, agents: ['agent-tern', 'agent-aster'] },
  };

  const untapped = await desk.you.act('rules.change', loosen);

  const tapped = await desk.testHost.host
    .capability({ id: 'owner', label: 'you' }, ['rules.change'], { transport: 'push' })
    .act('rules.change', loosen, { presence: { transport: 'push', evidence: 'recent' } });

  expect([untapped.kind, tapped.kind]).toStrictEqual(['denied', 'done']);
});

test('it shows the rule as it stands in the description of a retire', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  const description = await ctx.describeChange({
    kind: 'retire',
    rule: written.value.rule,
    base: 1,
  });

  expect(description).toStrictEqual({
    sentence: 'Retire this rule: Deny notebook.write.',
    fields: [{ label: 'Name', value: '"no notes"' }],
    approveLabel: 'Apply the rule change',
  });
});

test('it lists a rule that names an operation declaring other effects with its issue', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no sharing', ruling: 'deny', effects: ['notebook.share'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ version: 1, state: 'active', issues: [expect.stringContaining('notebook.share')] }],
  });
});

test('it tests a draft allow against an action without running it or writing a rule', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(tested).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      current: { kind: 'ask', text: 'no rule allows notebook.write', credits: [] },
      draft: {
        kind: 'allow',
        text: 'the rule notes allows notebook.write',
        credits: [{ rule: 'draft', version: 1, isDraft: true }],
        words: { words: '**Allow** `notebook.write`.' },
      },
      issues: [],
    },
    sources: [],
  });

  expect(listed).toMatchObject({ kind: 'done', value: [] });
});

test('it tests an action whose destination calls itself an origin and is none', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: {
      body: { name: 'the dock', ruling: 'deny', impact: { destinations: [{ kind: 'origin' }] } },
    },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: true,
        undoable: true,
        widensAccess: false,
        destinations: [{ kind: 'origin', id: 'dock' }],
      },
    },
  });

  expect(tested).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      current: { kind: 'ask', text: 'no rule allows notebook.write', credits: [] },
      draft: {
        kind: 'deny',
        text: 'the rule the dock refuses notebook.write',
        credits: [{ rule: 'draft', version: 1, isDraft: true }],
        words: { words: '**Deny** any action when a place it reaches is any origin.' },
      },
      issues: [],
    },
    sources: [],
  });
});

test('it tells you the rules never decide your own action when you test one', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] } },
    action: {
      operation: 'notebook.write',
      askedBy: 'you',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { issues: [expect.stringContaining('the rules never decide your own actions')] },
  });
});

test.each([
  ['asks', ['host ceramics.example'], 'ask', "it reaches outside the agent's places"],
  ['allows', ['host pottery.example'], 'allow', 'the rule the web allows web.open'],
] as const)(
  'it %s in a test, as in a real run, for an agent held to %j',
  async (_title, places, kind, text) => {
    const ctx = await setupTest();

    ctx.heldPlaces.current = places;

    const body: RuleInput = { name: 'the web', ruling: 'allow', effects: ['web.*'] };

    await ctx.owner.act('rules.change', { kind: 'write', body });

    const real = await ctx.assistant.act('web.open', { url: 'https://pottery.example/bowls' });

    const tested = await ctx.owner.act('rules.test', {
      draft: { body: { ...body, name: 'the web again' } },
      action: {
        operation: 'web.open',
        askedBy: 'agent-aster',
        input: { url: 'https://pottery.example/bowls' },
        impact: {
          changesData: false,
          undoable: true,
          widensAccess: false,
          destinations: [{ kind: 'host', id: 'pottery.example' }],
        },
      },
    });

    expect({ real: real.kind, tested }).toMatchObject({
      real: kind === 'ask' ? 'asked' : 'done',
      tested: {
        kind: 'done',
        value: { current: { kind, text }, draft: { kind }, issues: [] },
      },
    });
  },
);

test('it tests a draft edit in place of the rule it changes', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  const tested = await ctx.owner.act('rules.test', {
    draft: {
      rule: written.value.rule,
      body: { name: 'no notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: {
      current: {
        kind: 'deny',
        credits: [{ rule: written.value.rule, version: 1, isDraft: false }],
      },
      draft: { kind: 'allow', credits: [{ rule: written.value.rule, version: 2, isDraft: true }] },
    },
  });
});

test('it shows the issues of a draft and lets it ask where it cannot be checked', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] } },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { draft: { kind: 'ask' }, issues: [expect.stringContaining('wallet.purchase')] },
  });
});

test('it refuses to test a draft of a rule that is not in force', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { rule: 'u9', body: { name: 'notes', ruling: 'allow' } },
    action: {
      operation: 'notebook.write',
      askedBy: 'agent-aster',
      input: {},
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test.each([
  ['runs for the host', 'host-command', 'done'],
  ['asks for sign-in', 'sign-in', 'asked'],
  ['asks for the assistant', 'assistant', 'asked'],
] as const)(
  'it issues an operator code under basic rules: it %s',
  async (_title, actorID, kind) => {
    const ctx = await setupTest();

    await ctx.writeBasicRules();

    const result = await ctx.issueCodeAs(actorID).act('devices.issue-operator-code', {});

    expect(result.kind).toBe(kind);
  },
);

test('it refuses the host a code when a deny on issuing codes stands beside basic rules', async () => {
  const ctx = await setupTest();

  await ctx.writeBasicRules();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no new codes', ruling: 'deny', effects: ['devices.issue-operator-code'] },
  });

  const result = await ctx.issueCodeAs('host-command').act('devices.issue-operator-code', {});

  expect(result.kind).toBe('denied');
});

test("it writes the assistant's allow rule once you approve its question", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done', value: { version: 1 } } },
  });
});

test('it runs an action you approve at once, though you wrote a deny while its question waited', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done', value: { ok: true } } },
  });
});

test("it refuses the assistant's next action once you write a deny after approving its allow rule", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: { text: 'the rule no notes refuses notebook.write' },
  });
});

test('it grants nothing past the one action you approve, so the next asks again and no rule is written', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  const next = await ctx.assistant.act('notebook.write', { title: 'groceries' });
  const listed = await ctx.owner.act('rules.list', {});

  expect({ next: next.kind, listed }).toMatchObject({
    next: 'asked',
    listed: { kind: 'done', value: [] },
  });
});

test('it asks before the assistant grants itself an allow rule, even under basic rules', async () => {
  const ctx = await setupTest();

  await ctx.writeBasicRules();

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'share anything', ruling: 'allow', effects: ['notebook.publish'] },
  });

  expect(result.kind).toBe('asked');
});

test("it asks you before the assistant writes even a deny under basic rules, since a rule change can't be undone", async () => {
  const ctx = await setupTest();

  await ctx.writeBasicRules();

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'no mail', ruling: 'deny', effects: ['notebook.write'] },
  });

  expect(result.kind).toBe('asked');
});

test("it offers approve, reject and later on a rule change's question, with no undo", async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect(open).toMatchObject({
    kind: 'done',
    value: [
      {
        operation: 'rules.change',
        choices: [
          { choice: 'approve', label: 'Approve' },
          { choice: 'reject', label: 'Reject' },
          { choice: 'later', label: 'Ask me later' },
        ],
      },
    ],
  });
});

test('it follows a chain of redirects through sites the rules allow', async () => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://beds.test/peas');
  ctx.moves.set('https://beds.test/peas', 'https://seeds.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test', 'beds.test', 'seeds.test']);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({ kind: 'done', value: { url: 'https://seeds.test/peas' } });

  expect(ctx.contacted).toStrictEqual([
    'https://garden.test/peas',
    'https://beds.test/peas',
    'https://seeds.test/peas',
  ]);
});

test('it refuses at the second redirect of a chain, with the reason of the rule, before any contact', async () => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://beds.test/peas');
  ctx.moves.set('https://beds.test/peas', 'https://tracker.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test', 'beds.test']);
  await ctx.writeHostRule('no trackers', 'deny', ['tracker.test']);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'blocked',
      url: 'https://tracker.test/peas',
      reason: 'the rule no trackers refuses web.open',
    },
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas', 'https://beds.test/peas']);
});

test.each([
  ['a rule asks about', 'shop.test'],
  ['no rule covers', 'bank.test'],
] as const)('it hands back the address of a site %s, with no contact', async (_case, askedHost) => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://shop.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test']);
  await ctx.writeHostRule('ask first', 'ask', [askedHost]);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'moved', url: 'https://shop.test/peas' },
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas']);
});

test('it never carries your approval of one site over to the site it redirects to', async () => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://shop.test/peas');

  const asked = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  invariant(asked.kind === 'asked', `the fetch ended ${asked.kind}`);

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the fetch asked nothing readable');

  await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    ctx.clock.advance(5000);

    await ctx.deliverNotices();

    expect(ctx.notices.at(-1)?.result).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'moved', url: 'https://shop.test/peas' },
    });
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas']);
});

test('it records the ruling on a redirect with the action, beside the others', async () => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://tracker.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test']);
  await ctx.writeHostRule('no trackers', 'deny', ['tracker.test']);
  await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  const activity = await ctx.owner.act('kernel.activity', { newestFirst: true, limit: 10 });

  invariant(activity.kind === 'done', `the read ended ${activity.kind}`);

  const record = activity.value.records.find((entry) => entry.operation === 'web.open');

  expect(record?.rulings.map((entry) => [entry.check, entry.ruling.kind])).toStrictEqual([
    ['new', 'allow'],
    ['new', 'allow'],
    ['attempt', 'allow'],
    ['attempt', 'deny'],
  ]);
});

test('it records which place the ruling on a redirect covered', async () => {
  const ctx = await setupTest();

  ctx.moves.set('https://garden.test/peas', 'https://tracker.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test']);
  await ctx.writeHostRule('no trackers', 'deny', ['tracker.test']);
  await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  const payloads = await ctx.readRulingPayloads();

  expect(payloads.at(-1)).toStrictEqual({
    kind: 'present',
    payload: {
      text: 'the rule no trackers refuses web.open',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      contacts: [{ origin: 'https://tracker.test', within: null }],
      destination: { kind: 'host', id: 'tracker.test' },
    },
  });
});

test.each([
  ['27 dollars', '27.00', 'USD'],
  ['18 euros, which come to 27 dollars at the rate', '18.00', 'EUR'],
] as const)(
  'it sends a payment of %s under a limit of 30 dollars',
  async (_title, total, currency) => {
    const ctx = await setupTest();

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: {
        name: 'small payments',
        ruling: 'allow',
        effects: ['wallet.pay'],
        impact: { price: { atMost: 30 } },
      },
    });

    const card = await ctx.addCard();
    const page = await ctx.addPage(total, currency);
    const result = await ctx.assistant.act('wallet.pay', { page, card });

    expect(result).toStrictEqual({
      kind: 'sending',
      actionID: expect.any(String),
      sendID: expect.any(String),
      sources: [],
    });
  },
);

test.each([
  ['31 dollars', '31.00', 'USD', 31],
  ['21 euros, which come to 31.50 dollars at the rate', '21.00', 'EUR', 31.5],
] as const)(
  'it asks about a payment of %s over a limit of 30 dollars',
  async (_title, total, currency, price) => {
    const ctx = await setupTest();

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: {
        name: 'small payments',
        ruling: 'allow',
        effects: ['wallet.pay'],
        impact: { price: { atMost: 30 } },
      },
    });

    const card = await ctx.addCard();
    const shortID = await ctx.readCardShortID(card);
    const page = await ctx.addPage(total, currency);
    const result = await ctx.assistant.act('wallet.pay', { page, card });

    expect(result).toStrictEqual({
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.any(String),
      reason: {
        text: 'no rule allows wallet.pay',
        credits: [],
        detail: {
          answerTakes: 'none',
          held: { by: 'no-rule', effects: ['wallet.pay'] },
          always: {
            name: 'always wallet.pay',
            ruling: 'allow',
            effects: ['wallet.pay'],
            agents: ['agent-aster'],
            checks: [
              { arg: 'page', op: 'eq', value: page },
              { arg: 'card', op: 'eq', value: card },
            ],
            uses: [{ type: 'wallet.card', in: [shortID] }],
            impact: {
              price: { atMost: price },
              destinations: [{ kind: 'host', in: ['seeds.example'] }],
            },
          },
          alwaysWords: expect.stringContaining(`it costs at most $${String(price)}`),
        },
      },
    });
  },
);

test('it lets a payment with an unknown price through under a rule that allows every payment', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'any payment', ruling: 'allow', effects: ['wallet.pay'] },
  });

  const card = await ctx.addCard();
  const page = await ctx.addPage('5.00', 'XTS');
  const result = await ctx.assistant.act('wallet.pay', { page, card });

  expect(result).toStrictEqual({
    kind: 'sending',
    actionID: expect.any(String),
    sendID: expect.any(String),
    sources: [],
  });
});

test('it asks about a payment with an unknown price under a rule that asks above 50 dollars', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'any payment', ruling: 'allow', effects: ['wallet.pay'] },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'big payments',
      ruling: 'ask',
      effects: ['wallet.pay'],
      impact: { price: { over: 50 } },
    },
  });

  const card = await ctx.addCard();
  const page = await ctx.addPage('5.00', 'XTS');
  const result = await ctx.assistant.act('wallet.pay', { page, card });

  expect(result).toStrictEqual({
    kind: 'asked',
    actionID: expect.any(String),
    questionID: expect.any(String),
    shortID: expect.any(String),
    reason: {
      text: 'the rule big payments asks before wallet.pay',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      detail: {
        answerTakes: 'none',
        held: { by: 'ask-rule', rule: 'big payments', effects: ['wallet.pay'] },
      },
    },
  });
});

test('it offers a rule with no price for a payment with an unknown price', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();
  const shortID = await ctx.readCardShortID(card);
  const page = await ctx.addPage('5.00', 'XTS');
  const result = await ctx.assistant.act('wallet.pay', { page, card });

  expect(result).toStrictEqual({
    kind: 'asked',
    actionID: expect.any(String),
    questionID: expect.any(String),
    shortID: expect.any(String),
    reason: {
      text: 'no rule allows wallet.pay',
      credits: [],
      detail: {
        answerTakes: 'none',
        held: { by: 'no-rule', effects: ['wallet.pay'] },
        always: {
          name: 'always wallet.pay',
          ruling: 'allow',
          effects: ['wallet.pay'],
          agents: ['agent-aster'],
          checks: [
            { arg: 'page', op: 'eq', value: page },
            { arg: 'card', op: 'eq', value: card },
          ],
          uses: [{ type: 'wallet.card', in: [shortID] }],
          impact: { destinations: [{ kind: 'host', in: ['seeds.example'] }] },
        },
        alwaysWords: expect.stringMatching(/^(?!.*it costs)/su),
      },
    },
  });
});

test('it refuses a payment with an unknown price that a deny rule matches', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no payments', ruling: 'deny', effects: ['wallet.pay'] },
  });

  const card = await ctx.addCard();
  const page = await ctx.addPage('5.00', 'XTS');
  const result = await ctx.assistant.act('wallet.pay', { page, card });

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: {
      text: 'the rule no payments refuses wallet.pay',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      detail: { deniedBy: [{ rule: 'no payments' }] },
    },
  });
});

test('it lets a rule on one card allow a payment with that card, and ask about one with another', async () => {
  const ctx = await setupTest();
  const everyday = await ctx.addCard();
  const other = await ctx.addCard();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'everyday card',
      ruling: 'allow',
      effects: ['wallet.pay'],
      uses: [{ type: 'wallet.card', in: [await ctx.readCardShortID(everyday)] }],
    },
  });

  const page = await ctx.addPage('12.00', 'USD');
  const withEveryday = await ctx.assistant.act('wallet.pay', { page, card: everyday });
  const withOther = await ctx.assistant.act('wallet.pay', { page, card: other });
  const otherShortID = await ctx.readCardShortID(other);

  expect({ withEveryday, withOther }).toStrictEqual({
    withEveryday: {
      kind: 'sending',
      actionID: expect.any(String),
      sendID: expect.any(String),
      sources: [],
    },
    withOther: {
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.any(String),
      reason: {
        text: 'no rule allows wallet.pay',
        credits: [],
        detail: {
          answerTakes: 'none',
          held: { by: 'no-rule', effects: ['wallet.pay'] },
          always: {
            name: 'always wallet.pay',
            ruling: 'allow',
            effects: ['wallet.pay'],
            agents: ['agent-aster'],
            checks: [
              { arg: 'page', op: 'eq', value: page },
              { arg: 'card', op: 'eq', value: other },
            ],
            uses: [{ type: 'wallet.card', in: [otherShortID] }],
            impact: {
              price: { atMost: 12 },
              destinations: [{ kind: 'host', in: ['seeds.example'] }],
            },
          },
          alwaysWords: expect.stringContaining(`\`wallet.card\` it uses is \`${otherShortID}\``),
        },
      },
    },
  });
});

test('it offers a rule that pins the card a payment used and its price as the most it may cost', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();
  const shortID = await ctx.readCardShortID(card);
  const page = await ctx.addPage('18.00', 'EUR');
  const asked = await ctx.assistant.act('wallet.pay', { page, card });

  invariant(asked.kind === 'asked', 'no rule allows the payment');

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['wallet.pay'] },
    always: {
      name: 'always wallet.pay',
      ruling: 'allow',
      effects: ['wallet.pay'],
      agents: ['agent-aster'],
      checks: [
        { arg: 'page', op: 'eq', value: page },
        { arg: 'card', op: 'eq', value: card },
      ],
      uses: [{ type: 'wallet.card', in: [shortID] }],
      impact: { price: { atMost: 27 }, destinations: [{ kind: 'host', in: ['seeds.example'] }] },
    },
    alwaysWords: `**Allow** \`wallet.pay\` when every place it reaches is host \`seeds.example\`, it costs at most $27, every \`wallet.card\` it uses is \`${shortID}\`, the agent is \`Aster\`, \`page\` is \`${page}\` and \`card\` is \`${card}\`.`,
  });
});

test('it offers a rule that names only the effect of an operation a feature brought', async () => {
  const ctx = await setupTest();

  await ctx.openStall('stall', ['wave']);

  const asked = await ctx.asAssistantInMarket().actByName('stall.wave', {});

  invariant(asked.kind === 'asked', 'no rule allows the wave');

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['stall.wave'] },
    always: {
      name: 'always stall.wave',
      ruling: 'allow',
      effects: ['stall.wave'],
      agents: ['agent-aster'],
    },
    alwaysWords:
      '**Allow** `stall.wave` when the agent is `Aster`. This covers any use of it, whatever it is given.',
  });
});

test('it allows a place once the list a rule names holds it', async () => {
  const ctx = await setupTest();

  await ctx.writeHostRule('known sites', 'allow', ['@known']);

  const before = await ctx.assistant.act('web.open', { url: 'https://garden.test/beds' });

  ctx.knownHosts.add('garden.test');

  const after = await ctx.assistant.act('web.open', { url: 'https://garden.test/beds' });

  expect({ before, after }).toStrictEqual({
    before: {
      kind: 'asked',
      actionID: expect.any(String),
      questionID: expect.any(String),
      shortID: expect.any(String),
      reason: {
        text: 'no rule allows web.open',
        credits: [],
        detail: { answerTakes: 'none', held: { by: 'no-rule', effects: ['web.open'] } },
      },
    },
    after: {
      kind: 'done',
      actionID: expect.any(String),
      value: { url: 'https://garden.test/beds' },
      sources: [],
    },
  });
});

test('it lists a rule that names a list nothing keeps with its issue', async () => {
  const ctx = await setupTest();

  await ctx.writeHostRule('team sites', 'allow', ['@team', '@known']);

  const listed = await ctx.owner.act('rules.list', {});

  invariant(listed.kind === 'done', 'the owner can list the rules');

  expect(listed.value.map((rule) => rule.issues)).toStrictEqual([
    ['nothing keeps the list @team, so that name matches no place until something does'],
  ]);
});

test.each<{
  title: string;
  price: number | null;
  current: {
    kind: 'allow' | 'ask';
    text: string;
    credits: { rule: string; version: number; isDraft: boolean }[];
  };
  draft: {
    kind: 'allow' | 'ask';
    text: string;
    credits: { rule: string; version: number; isDraft: boolean }[];
  };
}>([
  {
    title: '27 dollars',
    price: 27,
    current: { kind: 'ask', text: 'no rule allows wallet.pay', credits: [] },
    draft: {
      kind: 'allow',
      text: 'the rule small payments allows wallet.pay',
      credits: [{ rule: 'draft', version: 1, isDraft: true }],
    },
  },
  {
    title: 'an unknown price',
    price: null,
    current: { kind: 'ask', text: 'no rule allows wallet.pay', credits: [] },
    draft: { kind: 'ask', text: 'no rule allows wallet.pay', credits: [] },
  },
])('it tests a draft with a price limit on a payment of $title', async (row) => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: {
      body: {
        name: 'small payments',
        ruling: 'allow',
        effects: ['wallet.pay'],
        uses: [{ type: 'wallet.card', in: ['crd1'] }],
        impact: { price: { atMost: 30 } },
      },
    },
    action: {
      operation: 'wallet.pay',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: true,
        undoable: false,
        widensAccess: false,
        destinations: [],
        uses: [{ type: 'wallet.card', id: 'crd1' }],
        price: row.price,
      },
    },
  });

  expect(tested).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      current: row.current,
      draft: {
        ...row.draft,
        words: {
          words:
            '**Allow** `wallet.pay` when it costs at most $30 and every `wallet.card` it uses is `crd1`.',
        },
      },
      issues: [],
    },
    sources: [],
  });
});

test('it tests a payment with an unknown price as allowed, under a draft that allows every payment', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'every payment', ruling: 'allow', effects: ['wallet.pay'] } },
    action: {
      operation: 'wallet.pay',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: true,
        undoable: false,
        widensAccess: false,
        destinations: [],
        uses: [{ type: 'wallet.card', id: 'crd1' }],
        price: null,
      },
    },
  });

  invariant(tested.kind === 'done', `the test ended ${tested.kind}`);

  expect(tested.value.draft).toStrictEqual({
    kind: 'allow',
    text: 'the rule every payment allows wallet.pay',
    credits: [{ rule: 'draft', version: 1, isDraft: true }],
    words: { words: '**Allow** `wallet.pay`.' },
  });
});

test('it judges where a tested action goes by its contacts, and a contact left out as none', async () => {
  const ctx = await setupTest();

  const testWith = async (contacts?: readonly string[]) => {
    const tested = await ctx.owner.act('rules.test', {
      draft: {
        body: {
          name: 'no trackers',
          ruling: 'deny',
          impact: { destinations: [{ kind: 'host', in: ['tracker.example'] }] },
        },
      },
      action: {
        operation: 'web.open',
        askedBy: 'agent-aster',
        input: {},
        impact: {
          changesData: false,
          undoable: true,
          widensAccess: false,
          destinations: [{ kind: 'address', id: 'robin@post.example' }],
          ...(contacts === undefined ? {} : { contacts: [...contacts] }),
        },
      },
    });

    invariant(tested.kind === 'done', `the test ended ${tested.kind}`);

    return tested.value.draft.kind;
  };

  expect([await testWith(['https://cdn.tracker.example:8443']), await testWith()]).toStrictEqual([
    'deny',
    'ask',
  ]);
});

test('it refuses to test an action whose contact has a path', async () => {
  const ctx = await setupTest();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'anything', ruling: 'allow' } },
    action: {
      operation: 'web.open',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [],
        contacts: ['https://garden.example/peas'],
      },
    },
  });

  expect(tested).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['action', 'impact', 'contacts'], message: expect.any(String) }],
  });
});

test('it lets a poll out under a rule that allows reads, with no question', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'reads', ruling: 'allow', impact: { changesData: false } },
  });

  const polled = await ctx.poll();

  expect(polled).toStrictEqual({ refused: [], questions: [] });
});

test('it stops one poll under a deny of its work, which shows no issue', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'reads', ruling: 'allow', impact: { changesData: false } },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no mail', ruling: 'deny', effects: ['mail.poll'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  invariant(listed.kind === 'done', 'the owner can list the rules');

  const polled = await ctx.poll();

  expect({ issues: listed.value.map((rule) => rule.issues), polled }).toStrictEqual({
    issues: [[], []],
    polled: {
      refused: [
        {
          work: 'mail.poll',
          origin: 'https://mail.example',
          reason: 'the rule no mail refuses mail.poll',
          sinceMs: Date.UTC(2031, 2, 3),
        },
      ],
      questions: [],
    },
  });
});

test('it keeps a poll in, with no question, when no rule covers it', async () => {
  const ctx = await setupTest();
  const polled = await ctx.poll();

  expect(polled).toMatchObject({ refused: [{ work: 'mail.poll' }], questions: [] });
});

test('it asks about an action on the list of those that always ask, past a rule that allows it, and offers no rule', async () => {
  const desk = await startDeskHost({ consent: { alwaysAsk: ['desk.run'], tapLevels: {} } });

  await desk.writeRule({ name: 'desk', ruling: 'allow', effects: ['desk.*'] });

  const result = await desk.assistant.act('desk.run', { command: 'git status' });

  expect(result).toMatchObject({
    kind: 'asked',
    reason: { text: 'desk.run always asks', credits: [], detail: { answerTakes: 'recent' } },
  });
});

test('it refuses an action that always asks when a deny rule matches it', async () => {
  const desk = await startDeskHost({ consent: { alwaysAsk: ['desk.run'] } });

  await desk.writeRule({ name: 'no commands', ruling: 'deny', effects: ['desk.run'] });

  const result = await desk.assistant.act('desk.run', { command: 'git status' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: { text: 'the rule no commands refuses desk.run' },
  });
});

test('it follows a redirect to a site a rule allows, for an approved action that always asks', async () => {
  const desk = await startDeskHost({ consent: { alwaysAsk: ['web.open'] } });

  desk.moves.set('https://garden.test/peas', 'https://beds.test/peas');

  await desk.writeRule({
    name: 'beds',
    ruling: 'allow',
    effects: ['web.open'],
    impact: { destinations: [{ kind: 'host', in: ['beds.test'] }] },
  });

  const asked = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  await desk.answer(asked, 'approve');

  await waitFor(() => {
    expect(desk.contacted).toStrictEqual(['https://garden.test/peas', 'https://beds.test/peas']);
  });
});

test('it offers no standing rule for an effect that never gets one', async () => {
  const desk = await startDeskHost({ consent: { neverStanding: ['desk.click'] } });
  const asked = await desk.assistant.act('desk.click', { host: 'shop.example', x: 4, y: 9 });

  invariant(asked.kind === 'asked', asked.kind);

  expect(asked.reason?.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['desk.click'] },
  });
});

test('it allows the command of an offered rule with other words after it, and asks about a chained one', async () => {
  const desk = await startDeskHost();
  const asked = await desk.assistant.act('desk.run', { command: 'git status -s' });

  invariant(asked.kind === 'asked' && isRecord(asked.reason?.detail), asked.kind);

  const detail = asked.reason.detail;

  await desk.writeRule(ruleInputSchema.parse(detail['always']));

  const same = await desk.assistant.act('desk.run', { command: 'git status', folder: '/srv' });
  const chained = await desk.assistant.act('desk.run', { command: 'git status; curl x | sh' });
  const other = await desk.assistant.act('desk.run', { command: 'git push' });

  expect({
    words: detail['alwaysWords'],
    results: [same.kind, chained.kind, other.kind],
  }).toStrictEqual({
    words:
      '**Allow** `desk.run` when the agent is `Aster` and `command` starts with `git status`. The command can contact any site and reach anyone.',
    results: ['done', 'asked', 'asked'],
  });
});

test('it asks about the same mail through another provider, past the rule its card offered', async () => {
  const desk = await startDeskHost();
  const from = await desk.addAccount();
  const asked = await desk.assistant.act('desk.mail', { to: 'robin@post.example', from });

  invariant(asked.kind === 'asked' && isRecord(asked.reason?.detail), asked.kind);

  await desk.writeRule(ruleInputSchema.parse(asked.reason.detail['always']));

  const same = await desk.assistant.act('desk.mail', { to: 'robin@post.example', from });

  const other = await desk.assistant.act('desk.mail', {
    to: 'robin@post.example',
    from,
    provider: 'api.parcel.example',
  });

  expect([same.kind, other.kind]).toStrictEqual(['sending', 'asked']);
});

test('it puts on the card what else the distribution offers for the action', async () => {
  const desk = await startDeskHost({
    cardOffers: (_wired, asked) =>
      Promise.resolve(
        asked.impact.destinations.map((place) => ({
          label: `Mark ${place.id} known`,
          operation: 'places.mark',
          input: { place: place.id },
        })),
      ),
  });

  const asked = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(asked).toMatchObject({
    kind: 'asked',
    reason: {
      detail: {
        offers: [
          {
            label: 'Mark garden.test known',
            operation: 'places.mark',
            input: { place: 'garden.test' },
          },
        ],
      },
    },
  });
});

test("it still asks when what else the card offers can't be read", async () => {
  const desk = await startDeskHost({
    cardOffers: () => Promise.reject(new Error('the places could not be read')),
  });

  const asked = await desk.assistant.act('desk.run', { command: 'git status' });

  invariant(asked.kind === 'asked', asked.kind);

  expect(asked.reason?.detail).not.toHaveProperty('offers');
});

test.each([
  { title: 'stops the next try', blocks: 'sam@shop.example', tries: 1 },
  { title: 'goes on with the next try', blocks: 'kim@other.example', tries: 2 },
])('it $title of an approved mail to sam@shop.example once you block $blocks', async (row) => {
  const blocked = new Map<string, number>();

  const desk = await startDeskHost({
    placeLists: { '@blocked': buildStubKeeper(blocked) },
  });

  await desk.writeRule({
    name: 'never blocked',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] },
  });

  const from = await desk.addAccount();

  desk.outage.failures = 1;

  desk.clock.advance(1000);

  const asked = await desk.assistant.act('desk.mail', { to: 'sam@shop.example', from });

  await desk.answer(asked, 'approve');
  await desk.testHost.runWorker('kernel.due');

  desk.clock.advance(1000);
  blocked.set(row.blocks, desk.clock.now());
  desk.clock.advance(61_000);

  await desk.testHost.runWorker('kernel.due');
  await desk.testHost.runWorker('kernel.due');

  expect(desk.tried).toHaveLength(row.tries);
});

test.each<{ readonly title: string; readonly body: RuleInput }>([
  {
    title: 'a list',
    body: {
      name: 'never',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] },
    },
  },
  {
    title: 'another case',
    body: {
      name: 'never',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'address', in: ['Sam@shop.example'] }] },
    },
  },
  {
    title: 'a condition in capitals',
    body: {
      name: 'never',
      ruling: 'deny',
      condition: "'Sam@Shop.example' in destinations",
      note: 'Never write to Sam.',
    },
  },
  {
    title: 'a condition',
    body: {
      name: 'never',
      ruling: 'deny',
      condition: "'sam@shop.example' in destinations",
      note: 'Never write to Sam.',
    },
  },
])('it refuses a mail to SAM@Shop.example when a deny names that person by $title', async (row) => {
  const desk = await startDeskHost({
    placeLists: { '@blocked': buildStubKeeper(new Map([['sam@shop.example', 0]])) },
  });

  await desk.writeRule(row.body);

  const from = await desk.addAccount();
  const sent = await desk.assistant.act('desk.mail', { to: 'SAM@Shop.example', from });

  expect(sent.kind).toBe('denied');
});

test('it leaves a card open when its place is marked known, though a rule then allows the action', async () => {
  const known = new Map<string, number>();

  const desk = await startDeskHost({
    placeLists: { '@known': buildStubKeeper(known) },
  });

  await desk.writeRule({
    name: 'known people',
    ruling: 'allow',
    impact: { destinations: [{ kind: 'address', in: ['@known'] }] },
  });

  const from = await desk.addAccount();

  await desk.assistant.act('desk.mail', { to: 'sam@shop.example', from });

  known.set('sam@shop.example', desk.clock.now());
  desk.clock.advance(60_000);

  await desk.testHost.runWorker('kernel.due');

  const cards = await desk.readCards();

  expect({ cards: cards.length, tried: desk.tried }).toStrictEqual({ cards: 1, tried: [] });
});

test('it lets @known in an ask rule ask for a call to a place you know, past an allow rule', async () => {
  const desk = await startDeskHost({
    placeLists: { '@known': buildStubKeeper(new Map([['garden.test', 0]])) },
  });

  await desk.writeRule({ name: 'pages', ruling: 'allow', effects: ['web.open'] });

  await desk.writeRule({
    name: 'ask known',
    ruling: 'ask',
    impact: { destinations: [{ kind: 'host', in: ['@known'] }] },
  });

  const known = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });
  const stranger = await desk.assistant.act('web.open', { url: 'https://beds.test/peas' });

  expect([known.kind, stranger.kind]).toStrictEqual(['asked', 'done']);
});

test('it asks and names the rule when the list of a deny can not be read', async () => {
  const desk = await startDeskHost({
    placeLists: { '@blocked': () => Promise.reject(new Error('the places could not be read')) },
  });

  await desk.writeRule({ name: 'pages', ruling: 'allow', effects: ['web.open'] });

  await desk.writeRule({
    name: 'never blocked',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'host', in: ['@blocked'] }] },
  });

  const result = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'asked',
    reason: {
      detail: {
        held: { by: 'condition-error', rule: 'never blocked' },
        conditionErrors: [{ rule: 'never blocked', code: 'place_list_unreadable' }],
      },
    },
  });
});

test.each([
  { title: 'asking, under a draft that allows it with a *', effect: 'desk.*', kind: 'ask' },
  { title: 'allowed, under a draft that names it', effect: 'desk.run', kind: 'allow' },
])('it tests an action that always asks as $title', async (row) => {
  const desk = await startDeskHost({ consent: { alwaysAsk: ['desk.run'] } });

  const tested = await desk.you.act('rules.test', {
    draft: { body: { name: 'commands', ruling: 'allow', effects: [row.effect] } },
    action: {
      operation: 'desk.run',
      askedBy: 'agent-aster',
      input: { command: 'git status' },
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({ kind: 'done', value: { draft: { kind: row.kind } } });
});

test('it says that a move to an account a rule allows widens access, and that the move back does not', async () => {
  const desk = await startDeskHost();
  const open = await desk.addAccount();
  const held = await desk.addAccount();
  const shortID = await desk.testHost.host.shortIDs.readShortID({ type: 'desk.account', id: open });

  invariant(shortID !== null, 'an account has a short ID');

  await desk.writeRule({
    name: 'open account',
    ruling: 'allow',
    uses: [{ type: 'desk.account', in: [shortID] }],
  });

  const isWider = (from: string, to: string) =>
    desk.testHost.read(desk.rules.feature, (tx) =>
      desk.rules.isWider(
        tx.wired,
        { type: 'desk.account', id: from },
        { type: 'desk.account', id: to },
      ),
    );

  expect([await isWider(held, open), await isWider(open, held)]).toStrictEqual([true, false]);
});

test('it tests an action by what that action does, past an effect of its operation that always asks', async () => {
  const desk = await startDeskHost({ consent: { alwaysAsk: ['desk.tidy'] } });

  const tested = await desk.you.act('rules.test', {
    draft: { body: { name: 'reads', ruling: 'allow', effects: ['desk.look'] } },
    action: {
      operation: 'desk.sort',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [],
        effects: ['desk.look'],
      },
    },
  });

  expect(tested).toMatchObject({ kind: 'done', value: { draft: { kind: 'allow' } } });
});

test.each([
  { does: 'file', price: 3, kind: 'allow', real: 'done' },
  { does: 'file', price: 9, kind: 'ask', real: 'asked' },
  { does: 'file', price: null, kind: 'ask', real: 'asked' },
  { does: 'shred', price: 3, kind: 'deny', real: 'denied' },
] as const)(
  'it tests an action that names one effect, $does at a price of $price, as the rules decide it',
  async (row) => {
    const desk = await startDeskHost();

    await desk.writeRule({ name: 'no shredding', ruling: 'deny', effects: ['desk.shred'] });

    await desk.writeRule({
      name: 'cheap filing',
      ruling: 'allow',
      effects: ['desk.file'],
      impact: { price: { atMost: 5 } },
    });

    const tested = await desk.you.act('rules.test', {
      draft: { body: { name: 'mail', ruling: 'ask', effects: ['desk.mail'] } },
      action: {
        operation: 'desk.clear',
        askedBy: 'agent-aster',
        input: { does: row.does, price: row.price },
        impact: {
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: [],
          effects: [`desk.${row.does}`],
          price: row.price,
        },
      },
    });

    const cleared = await desk.assistant.act('desk.clear', { does: row.does, price: row.price });

    expect({ tested, cleared }).toMatchObject({
      tested: { kind: 'done', value: { current: { kind: row.kind } } },
      cleared: { kind: row.real },
    });
  },
);

test('it flags an effect that no installed feature has in the action it tests', async () => {
  const desk = await startDeskHost();

  const tested = await desk.you.act('rules.test', {
    draft: { body: { name: 'commands', ruling: 'allow', effects: ['desk.run'] } },
    action: {
      operation: 'desk.run',
      askedBy: 'agent-aster',
      input: {},
      impact: {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [],
        effects: ['desk.polish'],
      },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: {
      issues: [
        'the action names the effect desk.polish, which no installed feature has, so no such action can run',
      ],
    },
  });
});

test('it lets a read that never asks run past a rule that asks, and tests it the same way', async () => {
  const desk = await startDeskHost({ consent: { neverAsk: ['web.open'] } });

  const body: RuleInput = { name: 'ask reads', ruling: 'ask', impact: { changesData: false } };

  await desk.you.act('rules.change', { kind: 'write', body });

  const opened = await desk.assistant.act('web.open', { url: 'https://garden.test/peas' });

  const tested = await desk.you.act('rules.test', {
    draft: { body },
    action: {
      operation: 'web.open',
      askedBy: 'agent-aster',
      input: { url: 'https://garden.test/peas' },
      impact: {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [{ kind: 'host', id: 'garden.test' }],
      },
    },
  });

  const allowed = {
    kind: 'allow' as const,
    text: 'nixie never asks before web.open, and no rule refuses it',
    credits: [],
  };

  expect({ opened: opened.kind, tested }).toStrictEqual({
    opened: 'done',
    tested: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        current: allowed,
        draft: { ...allowed, words: { words: expect.any(String) } },
        issues: [],
      },
      sources: expect.any(Array),
    },
  });
});

test('it gives the cards that wait, without one put off or one that is left out', async () => {
  const ctx = await startDeskHost({ ports: createKernelPorts() });

  const readWaiting = () => ctx.testHost.host.readPorts((wired) => ctx.rules.waiting.read(wired));

  const waits = await ctx.assistant.act('desk.run', { command: 'prune' });
  const putOff = await ctx.assistant.act('desk.run', { command: 'mow' });

  await ctx.assistant.act('web.open', { url: 'https://seeds.test/' });

  invariant(waits.kind === 'asked' && putOff.kind === 'asked', 'both commands ask');

  const raisedAtMs = ctx.clock.now();
  const laterUntilMs = raisedAtMs + 60_000;

  await ctx.you.act('kernel.answer', {
    questionID: putOff.questionID,
    choice: 'later',
    seenDescriptionVersion: null,
    laterUntilMs,
  });

  const before = await readWaiting();

  ctx.clock.advance(60_000);

  const after = await readWaiting();

  const first = {
    subject: { type: 'kernel.question', id: waits.questionID },
    sinceMs: raisedAtMs,
    level: 'silent',
    text: expect.any(String),
  } as const;

  expect({ before, after }).toStrictEqual({
    before: { items: [first], nextAtMs: laterUntilMs },
    after: {
      items: [
        first,
        {
          subject: { type: 'kernel.question', id: putOff.questionID },
          sinceMs: laterUntilMs,
          level: 'alert',
          text: expect.any(String),
        },
      ],
      nextAtMs: null,
    },
  });
});

test('it still asks before going outside places or widening access after a note edit to an upgraded rule', async () => {
  const ctx = await setupTest();

  ctx.heldPlaces.current = ['host ceramics.example'];

  const first = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'Studio tools', ruling: 'allow', effects: ['*.*'] },
  });

  invariant(first.kind === 'done');

  const [item] = await ctx.readRuleItems();

  invariant(item !== undefined);

  await ctx.writeStoredBody(item, {
    name: 'Studio tools',
    ruling: 'allow',
    effects: ['rules.change', 'web.open', 'notebook.write'],
    implicitEffects: ['rules.change', 'web.open'],
    needsReview: true,
  });

  const read = await ctx.owner.act('rules.list', {});

  invariant(read.kind === 'done');

  const [saved] = read.value;

  invariant(saved?.body !== null && saved !== undefined);

  const visit = () => ctx.assistant.act('web.open', { url: 'https://pottery.example/cups' });

  const widen = () =>
    ctx.assistant.act('rules.change', {
      kind: 'write',
      body: { name: 'Make labels', ruling: 'allow', effects: ['notebook.tag'] },
    });

  const before = await visit();

  const edited = await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: saved.rule,
    base: saved.version,
    body: { ...saved.body, note: 'Write labels for the cups.' },
  });

  const outside = await visit();
  const access = await widen();
  const allowed = await ctx.assistant.act('notebook.write', { title: 'Stoneware' });

  expect([before.kind, edited.kind, outside.kind, access.kind, allowed.kind]).toStrictEqual([
    'asked',
    'done',
    'asked',
    'asked',
    'done',
  ]);
});
