import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { allowAll, createInstallation, defineFeature, done } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { buildTestPlan, createTestPassNetwork } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import type { Sites } from '@heynixie/secrets';
import { openNewStore } from '@heynixie/store-sqlite';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { listNixieSurfaces } from '../loop/list-nixie-surfaces.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import { systemIDs } from '../start/system-ids.ts';
import { buildTestNixie } from '../start/test-utils/build-test-nixie.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';

interface FormerAccount {
  readonly name: 'images' | 'calls' | 'recordings';
  readonly subject: 'connection' | 'speech' | 'listener';
  readonly prefix: string;
  readonly settingsPrefix: string;
  readonly type: string;
  readonly sites: Sites;
  readonly contacts: readonly string[];
  readonly kind: 'images.connected' | 'calls.key-changed' | 'recordings.connected';
  readonly clear: (ref: string, actionID: string) => JsonObject;
  readonly settings: JsonObject;
}

async function setupTest() {
  const cleanup = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-account-upgrade-'));

  cleanup.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    homeZone: 'UTC',
  };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const deps = {
    clock: buildJourneyClock(Date.parse('2031-05-16T12:00:00Z')),
    ids: systemIDs,
    log: throwHookFailure,
  };

  const gemini = 'https://generativelanguage.googleapis.com';
  const speech = 'https://api.grok.com';
  const header = { kind: 'header', header: 'x-goog-api-key' } as const;
  const dollars = { '1024x1024': 0.17, '1536x1024': 0.21, '1024x1536': 0.25 };

  // Use the event bodies and approved placements from 0.225.0. The same value in two slots
  // still belongs to two accounts. Only the former caller can create the encrypted reference.
  const previous: FormerAccount[] = [
    {
      name: 'images',
      subject: 'connection',
      prefix: 'imc',
      settingsPrefix: 'ims',
      type: 'provider-key',
      sites: {
        origins: [gemini],
        paths: ['/v1beta/interactions', '/v1beta/models'],
        methods: ['POST', 'GET'],
        placement: header,
      },
      contacts: [],
      kind: 'images.connected',
      clear: (ref) => ({ provider: 'gemini', ref }),
      settings: {
        defaultProfile: 'rug',
        profiles: { rug: { provider: 'gemini', model: 'printed-rug', dollars } },
      },
    },
    {
      name: 'calls',
      subject: 'speech',
      prefix: 'csp',
      settingsPrefix: 'cst',
      type: 'speech-key',
      sites: {
        origins: [speech],
        paths: ['/v1/'],
        methods: ['GET'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
      contacts: [speech],
      kind: 'calls.key-changed',
      clear: (ref, actionID) => ({ key: { ref, actionID } }),
      settings: { model: 'ferry-voice', voice: 'eve', dollarsPerMinute: 0.07 },
    },
    {
      name: 'recordings',
      subject: 'listener',
      prefix: 'lis',
      settingsPrefix: 'rcs',
      type: 'listener-key',
      sites: { origins: [gemini], methods: ['GET', 'POST', 'DELETE'], placement: header },
      contacts: [gemini],
      kind: 'recordings.connected',
      clear: (ref, actionID) => ({ keyRef: ref, actionID }),
      settings: { model: 'sounder', dollarsPerSecond: 0.0004, dollarsPerQuestion: 0.04 },
    },
  ];

  const features = previous.map((account) => {
    const keys = secrets.use({ type: account.type, releaseSites: [account.sites] });

    const kit = defineFeature<object>()({
      name: account.name,
      subjects: {
        [account.subject]: { shortIDPrefix: account.prefix, forget: 'never' },
        settings: { shortIDPrefix: account.settingsPrefix, forget: 'never' },
      },
      migrations: [],
      uses: { keys },
    });

    const connect = kit.operation({
      description: 'Connect the former account.',
      input: z.strictObject({}),
      output: z.null(),
      impact: () => ({
        changesData: true,
        undoable: false,
        widensAccess: true,
        destinations: [],
        contacts: account.contacts,
      }),
      describe: () => ({ sentence: 'Connect a provider', fields: [] }),
      apply: async (tx) => {
        const saved = await kit.uses.keys.put(tx, {
          label: account.name,
          value: 'orchid-linen-hazel',
          sites: account.sites,
        });

        await tx.append({
          subject: tx.newSubject(`${account.name}.${account.subject}`),
          kind: account.kind,
          clear: account.clear(saved.ref, tx.action.id),
        });

        await tx.append({
          subject: tx.newSubject(`${account.name}.settings`),
          kind: `${account.name}.settings-changed`,
          clear: { settings: { version: 1, keys: Object.keys(account.settings) } },
          payload: { values: account.settings },
        });

        return done(null);
      },
    });

    return kit.feature({
      operations: { [`${account.name}.connect`]: connect },
      projections: [
        kit.projection({
          name: 'previous',
          version: 1,
          kinds: [account.kind, `${account.name}.settings-changed`],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    });
  });

  const rules = defineFeature<object>()({ name: 'rules', subjects: {}, migrations: [] });
  const proposalInput = z.object({ kind: z.literal('write'), body: z.json() });
  let keep = '';

  const proposals = rules.feature({
    operations: {
      'rules.change': rules.operation({
        description: 'Write a rule.',
        input: proposalInput,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          widensAccess: true,
          destinations: [],
        }),
        describe: () => ({ sentence: 'Write a rule', fields: [] }),
        apply: () => Promise.resolve(done(null)),
      }),
    },
  });

  const opened = await openNewStore(config, deps);

  invariant(opened.kind === 'opened');

  const created = await createInstallation(opened.store, {
    ...deps,
    keyRing: opened.keyRing,

    // This installation still assigned a role to the assistant.
    roles: { ...NIXIE_ROLES, assistant: 'the assistant' },
    build: (actors) => ({
      plan: buildTestPlan({
        features: [...features, proposals],
        services: [secrets.create({ alsoKnown: new Set() })],
        authority: {
          questionAccess: (id) => (id === actors.owner.id ? 'answer' : 'read'),
          coversContact: (id) => id === actors.owner.id,
        },
        policy: (_wired, input) =>
          input.actor.id === actors.owner.id
            ? allowAll()
            : Promise.resolve({ kind: 'ask', reason: { text: 'Ask before sharing', credits: [] } }),
      }),
      initialize: async (act) => {
        for (const account of previous) {
          const result = await act('owner', `${account.name}.connect`, {});

          invariant(result.kind === 'done', result.kind);
        }

        const draw = await act('assistant', 'images.connect', {});

        const rule = await act('assistant', 'rules.change', {
          kind: 'write',
          body: { name: 'Listen', ruling: 'allow', effects: ['recordings.connect'] },
        });

        invariant(
          draw.kind === 'asked' && rule.kind === 'asked',
          'The two old approvals were open.',
        );

        const unrelated = await act('assistant', 'rules.change', {
          kind: 'write',
          body: { name: 'Write labels', ruling: 'allow', effects: ['notebook.write'] },
        });

        invariant(unrelated.kind === 'asked');

        keep = unrelated.questionID;
      },
    }),
  });

  invariant(created.kind === 'created');

  const net = createTestPassNetwork();

  const read = async (stage: 'interrupt' | 'omit' | 'full') => {
    const hasRecordings = stage !== 'omit';

    const started = await startInlineNixie(config, deps, {
      openNetwork: () => ({ ...net.network, localOrigins: new Set() }),
      buildNixie: (actors, parts) => {
        const built = buildTestNixie(actors, parts, undefined, {
          listSurfaces: listNixieSurfaces,
          hasScripts: true,
          hasRecordings,
        });

        const upgrade = built.plan.upgrade;

        invariant(upgrade !== undefined);
        invariant(built.plan.formerOperations?.get('calls.connect') === 'calls');

        if (stage !== 'interrupt') {
          return built;
        }

        return {
          ...built,
          plan: {
            ...built.plan,
            upgrade: async (...args) => {
              await upgrade(...args);

              throw new Error('Power lost before the import commit');
            },
          },
        };
      },
    });

    invariant(started.kind === 'started', () => JSON.stringify(started));

    const nixie = started.nixie;

    try {
      const you = nixie.you;

      const models = await you.act('models.read', {});
      const images = await you.act('images.read-settings', {});
      const calls = await you.act('calls.read', {});
      const questions = await you.act('kernel.questions', { state: 'open' });

      const recordings = hasRecordings ? await you.act('recordings.read', {}) : null;

      invariant(
        models.kind === 'done' &&
          images.kind === 'done' &&
          calls.kind === 'done' &&
          questions.kind === 'done',
      );

      invariant(recordings === null || recordings.kind === 'done');

      return {
        accounts: models.value.connections.map((account) => ({
          id: account.connectionID,
          provider: account.provider,
          permissions: account.permissions,
        })),
        pictures: images.value.profiles['rug'],
        speech: calls.value.settings,
        canCall: calls.value.isConnected,
        recordings: recordings?.value,
        open: questions.value.map((question) => String(question.id)),
      };
    } finally {
      await nixie.stop({ graceMs: 0 });
    }
  };

  return {
    read,
    keep,
    dollars,
    rebuild: async () => {
      const db = await openInlineStore(config.dataPath, deps);

      try {
        await seedStaleProjections(db);
      } finally {
        await db.close();
      }
    },
  };
}

test('it rolls back a partial import, adds the missing listener later and replays all three accounts once', async () => {
  const ctx = await setupTest();

  await expect(ctx.read('interrupt')).rejects.toThrow('Power lost before the import commit');

  const first = await ctx.read('omit');
  const together = await ctx.read('full');

  await ctx.rebuild();

  const replay = await ctx.read('full');

  expect(first.accounts).toHaveLength(2);
  expect(first.open).toStrictEqual([ctx.keep]);
  expect(together.accounts).toHaveLength(3);
  expect(new Set(together.accounts.map((account) => account.id)).size).toBe(3);

  invariant(
    first.pictures?.connectionID !== undefined &&
      first.speech.connectionID !== undefined &&
      typeof together.recordings?.connectionID === 'string',
  );

  expect(together.accounts).toStrictEqual([
    { id: first.pictures?.connectionID, provider: 'gemini', permissions: ['pictures'] },
    { id: first.speech.connectionID, provider: 'xai', permissions: ['live-speech'] },
    { id: together.recordings?.connectionID, provider: 'gemini', permissions: ['recordings'] },
  ]);

  expect(together.pictures).toMatchObject({ model: 'printed-rug', dollars: ctx.dollars });
  expect(together.canCall).toBe(true);

  expect(together.speech).toMatchObject({
    model: 'ferry-voice',
    voice: 'eve',
    dollarsPerMinute: 0.07,
  });

  expect(together.recordings).toMatchObject({
    isConnected: true,
    model: 'sounder',
    dollarsPerSecond: 0.0004,
    dollarsPerQuestion: 0.04,
  });

  expect(replay).toStrictEqual(together);
});
