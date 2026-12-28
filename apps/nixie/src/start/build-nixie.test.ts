import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineFeature, done, field, listOperations } from '@heynixie/kernel';
import { countCalls, manualClock, readOutside, startTestHost } from '@heynixie/kernel/test-utils';
import { createRules } from '@heynixie/rules';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { listNixieSurfaces } from '../loop/list-nixie-surfaces.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { assembleNixie } from './assemble-nixie.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import type { NixieFeatures } from './build-nixie-features.ts';
import { buildNixieTables } from './build-nixie-tables.ts';
import type { NixieTables } from './build-nixie-tables.ts';
import { buildNixie } from './build-nixie.ts';
import { LONG_QUESTION_OPERATIONS, TASK_SETTING_TOOLS } from './constants.ts';
import { makeNixieReach } from './make-nixie-reach.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { startInlineNixie } from './test-utils/start-inline-nixie.ts';
import { buildTestNixie } from './test-utils/start-test-nixie.ts';
import type { UntypedFeature } from './types.ts';

function setupTest() {
  return {
    build: (code?: NixieCodeRunner, mountedSecrets?: Set<string>) =>
      buildNixie(buildMockActors(), {
        homeZone: 'UTC',
        clock: systemClock,
        ids: systemIDs,
        log: () => {},
        ...(code === undefined ? {} : { code }),
        ...(mountedSecrets === undefined ? {} : { mountedSecrets }),
      }),

    // Starts nixie on an installed store with rules that take the assistant's work as delegated by a
    // guest, whom they can't resolve while isResolved is false.
    startDelegated: async () => {
      const stack = createTestStack();

      const folder = await mkdtemp(join(tmpdir(), 'nixie-delegated-'));

      stack.defer(() => rm(folder, { recursive: true, force: true }));

      const store = await writeInstalledStore(folder);

      const clock = manualClock(systemClock.now());
      const callers = { isResolved: true };

      const started = await startInlineNixie(
        { ...store, homeZone: 'UTC' },
        { clock, ids: systemIDs, log: throwHookFailure },
        {
          buildNixie: (actors, parts) => {
            const built = buildNixieFeatures(
              actors,
              parts,
              makeNixieReach((): NixieTables => tables),
              listNixieSurfaces,
            );

            const ruling = createRules({
              maxMandateHours: 24,
              grants: null,
              consent: buildNixieConsent(actors, { canTap: false, isPresent: () => false }),
              readZone: () => Promise.resolve('UTC'),
              readCallers: () => {
                const guest = { actor: { id: 'guest', label: 'a guest' }, cause: [] };
                const chain = callers.isResolved ? [guest] : null;

                return Promise.resolve(chain);
              },
            });

            const features: [...NixieFeatures['features'], ...UntypedFeature[]] = [
              ...built.features,
            ];

            features.splice(
              features.findIndex((feature) => feature.name === 'rules'),
              1,
              ruling.feature,
            );

            const tables = buildNixieTables(parts, features);

            return assembleNixie(actors, parts, { ...built, ruling }, tables);
          },
        },
      );

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return { nixie: started.nixie, clock, callers };
    },

    // Starts a host under the rules' own policy that installs the rules beside one feature,
    // whose action uses a named thing, and installs no assistant. The policy reads who is signed in.
    startRulesAlone: async () => {
      const actors = buildMockActors();

      const kit = defineFeature<object>()({
        name: 'shed',
        subjects: { key: { shortIDPrefix: 'key', forget: 'plain' } },
        migrations: [],
      });

      const keyOutput = z.object({ key: field.id('shed.key') });
      const unlockedOutput = z.object({ kind: z.literal('unlocked') });

      const addKey = kit.operation({
        description: 'Adds a key to the shed.',
        input: z.object({}),
        output: keyOutput,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Add a key', fields: [] }),
        apply: async (tx) => {
          const key = tx.newSubject('shed.key');

          await tx.append({ kind: 'shed.key-added', subject: key });

          return done({ key: key.id });
        },
      });

      const unlock = kit.operation({
        description: 'Unlocks the shed with one key.',
        input: z.object({ key: z.string() }),
        output: unlockedOutput,
        impact: (input) => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
          uses: [{ type: 'shed.key', id: input.key }],
        }),
        describe: () => ({ sentence: 'Unlock the shed', fields: [] }),
        apply: () => done({ kind: 'unlocked' as const }),
      });

      const keys = kit.projection({
        name: 'keys',
        version: 1,
        kinds: ['shed.key-added'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      });

      const shed = kit.feature({
        operations: { 'shed.add-key': addKey, 'shed.unlock': unlock },
        projections: [keys],
      });

      const nixie = buildTestNixie(
        actors,
        { homeZone: 'UTC', clock: manualClock(0), ids: systemIDs, log: () => {} },
        () => ({
          features: [shed],
          rows: { 'shed.add-key': ['you'], 'shed.unlock': ['conversation'] },
        }),
      );

      const testHost = await startTestHost({
        features: [nixie.built.ruling.feature, shed],

        // The rules tell the conversation about its mandates, through the threads.
        services: [nixie.built.devices, nixie.built.search, nixie.built.assistant.threads],

        // The plan's policy also asks the conversation what you stopped, which this host leaves out.
        policy: nixie.built.ruling.policy,
        actors: Object.values(actors),
      });

      return {
        you: testHost.host.capability(actors.owner, ['rules.change', 'shed.add-key']),
        assistant: testHost.host.capability(actors.assistant, ['shed.unlock']),
        readShortID: (key: string) =>
          testHost.host.shortIDs.readShortID({ type: 'shed.key', id: key }),
      };
    },
  };
}

test('it installs the feature of each name in the lists of what asks, so a misspelled feature is found here', () => {
  const nixie = setupTest().build();
  const actors = buildMockActors();
  const consent = buildNixieConsent(actors, { canTap: true, isPresent: () => true });

  const installed = new Set([
    ...nixie.plan.features.map((feature) => feature.name),
    ...nixie.plan.services.flatMap((service) => service.owner?.name ?? []),
    'kernel',
  ]);

  const named = [
    ...consent.alwaysAsk,
    ...consent.neverStanding,
    ...consent.neverAsk,
    ...consent.leftOutOfOfferedRules,
    ...Object.keys(consent.tapLevels),
    ...Object.keys(consent.questionLimitByOperationMs ?? {}),
    ...consent.widenByRule.flatMap((entry) => entry.operations),
  ];

  const unknown = named.filter((name) => !installed.has(name.slice(0, name.indexOf('.'))));

  expect(unknown).toStrictEqual([]);
});

test('it builds the distribution with no file, process or network', () => {
  const ctx = setupTest();
  const before = readOutside();

  const calls = countCalls(() => {
    ctx.build();
  });

  const after = readOutside();

  // A file that an earlier test left open can close meanwhile, so only what opened counts.
  const opened = after.open.filter((file) => !before.open.includes(file));

  expect({ opened, children: after.children, calls }).toStrictEqual({
    opened: [],
    children: before.children,
    calls: 0,
  });
});

test('it leaves out a part whose feature is off', () => {
  const ctx = setupTest();
  const withCode = ctx.build({ runtime: createFakeRuntime().runtime, image: 'nixie-code' });
  const without = ctx.build();

  const services = new Set(without.plan.services.map((service) => service.key));
  const reached = new Set(without.capabilities.forKind('conversation'));

  expect({
    services: withCode.plan.services
      .map((service) => service.key)
      .filter((key) => !services.has(key)),
    reached: withCode.capabilities.forKind('conversation').filter((name) => !reached.has(name)),
  }).toStrictEqual({ services: ['sandboxes'], reached: ['code.run'] });
});

test("it reads a card's file line through the files service, so the card names the file", () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.plan.readFileFacts).toBe(built.built.files.readFileFacts);
});

test('it asks the rules whether who asked for work is resolved, also with no callers to read, so such work can wait', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.plan.readIsWorkResolved).toBe(built.built.ruling.readIsWorkResolved);
});

test('it scrubs every result through the secrets service, so a known secret never stays in what nixie keeps', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.plan.scrubText).toBe(built.built.secretsService.scrubText);
});

test('it scrubs every payload through the secrets service, so no event holds a secret of the host', () => {
  const ctx = setupTest();
  const built = ctx.build(undefined, new Set(['sow-deep-at-dawn']));

  const payload = built.plan.scrubPayload({
    kind: 'garden.planted',
    clear: {},
    payload: { note: 'say sow-deep-at-dawn' },
  });

  expect(payload).toStrictEqual({ note: 'say [secret removed]' });
});

test('it keeps each part of a lock whole, also where it reads like a secret of the host', () => {
  const ctx = setupTest();
  const built = ctx.build(undefined, new Set(['sow-deep-at-dawn']));

  const payload = built.plan.scrubPayload({
    kind: 'vault.lock-copy-added',
    clear: {},
    payload: { copy: 'ab-sow-deep-at-dawn-yz' },
  });

  expect(payload).toStrictEqual({ copy: 'ab-sow-deep-at-dawn-yz' });
});

test('it keeps what each action returned for a year', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.plan.resultsKeptMs).toBe(31_536_000_000);
});

test('it turns on the sandboxes service beside the others when a code image is set, so each code run gets a sandbox', () => {
  const ctx = setupTest();
  const built = ctx.build({ runtime: createFakeRuntime().runtime, image: 'nixie-code' });

  expect(built.plan.services.map((service) => service.key)).toStrictEqual([
    'devices',
    'timers',
    'sandboxes',
    'search',
    'files',
    'secrets',
    'threads',
    'agent',
  ]);
});

test('it turns on the devices, the timers, search, the files, the secrets, the threads and the agent service, and no sandboxes service with no code image, so reminders, tasks, search, files, secrets and turns run with no loop code in the app', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.plan.services.map((service) => service.key)).toStrictEqual([
    'devices',
    'timers',
    'search',
    'files',
    'secrets',
    'threads',
    'agent',
  ]);
});

test('it gives the conversation and a task the activity, and only you what a past action was given and returned', () => {
  const ctx = setupTest();
  const built = ctx.build();

  const conversation = new Set(built.capabilities.forKind('conversation'));
  const tasks = new Set(built.built.assistant.listTaskTools().map((tool) => tool.operation));

  expect({
    conversation: ['kernel.activity', 'kernel.result'].map((operation) =>
      conversation.has(operation),
    ),
    tasks: ['kernel.activity', 'kernel.result'].map((operation) => tasks.has(operation)),
    result: ['you', 'conversation', 'tasks', 'host', 'sign-in', 'context'].filter((kind) =>
      built.capabilities.forKind(kind).includes('kernel.result'),
    ),
  }).toStrictEqual({ conversation: [true, false], tasks: [true, false], result: ['you'] });
});

test('it knows each memory tool that a task may hold, so a task without memory gets none', () => {
  const ctx = setupTest();
  const tasks = ctx.build().built.assistant.listTaskTools();

  expect(
    tasks.map((tool) => tool.operation).filter((operation) => operation.startsWith('memory.')),
  ).toIncludeSameMembers([...TASK_SETTING_TOOLS.memoryReads, ...TASK_SETTING_TOOLS.memoryWrites]);
});

test('it installs every operation the consent config sets a longer wait for', () => {
  const ctx = setupTest();
  const built = ctx.build();

  const installed = listOperations(built.plan.features, built.plan.services).map(
    (listed) => listed.operation,
  );

  expect(installed).toIncludeAllMembers([...LONG_QUESTION_OPERATIONS]);
});

test('it lets a rule allow an action by the short ID of the thing it uses, on a host with no assistant', async () => {
  const ctx = setupTest();

  const host = await ctx.startRulesAlone();
  const added = await host.you.act('shed.add-key', {});

  invariant(added.kind === 'done', `the key was not added: ${added.kind}`);

  const shortID = await host.readShortID(added.value.key);

  invariant(shortID !== null, 'a key has a short ID');

  await host.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'this key',
      ruling: 'allow',
      effects: ['shed.unlock'],
      uses: [{ type: 'shed.key', in: [shortID] }],
    },
  });

  const unlocked = await host.assistant.act('shed.unlock', { key: added.value.key });

  expect(unlocked).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'unlocked' },
    sources: [],
    changed: expect.any(String),
  });
});

test("it holds your approval while who asked for it can't be resolved, and runs it once they can", async () => {
  const delegated = await setupTest().startDelegated();

  const nixie = delegated.nixie;

  await nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before a reminder', ruling: 'ask', effects: ['reminders.set'] },
  });

  const asked = await nixie.host
    .capability(nixie.actors.assistant, ['reminders.set'])
    .act('reminders.set', {
      name: 'Gate',
      note: 'Oil the gate',
      when: { at: delegated.clock.now() + 86_400_000 },
    });

  invariant(asked.kind === 'asked', () => `the reminder asks: ${JSON.stringify(asked)}`);

  const cards = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(cards.kind === 'done', `the cards read ended ${cards.kind}`);

  const card = cards.value.find((question) => question.id === asked.questionID);

  invariant(card?.description.kind === 'drawn', 'the card is open');

  delegated.callers.isResolved = false;

  const answered = await nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: expect.toBeArray(),
    value: {
      kind: 'held',
      by: [
        {
          subject: { type: 'kernel.actor', id: nixie.actors.assistant.id },
          reason: 'kernel.unresolved-caller',
          sinceMs: expect.any(Number),
        },
      ],
    },
  });

  delegated.callers.isResolved = true;

  await waitFor(async () => {
    delegated.clock.advance(60_000);

    const read = await nixie.you.act('kernel.result', { actionID: asked.actionID });

    expect(read).toMatchObject({ value: { result: { kind: 'done' } } });
  });
});
