import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActionID, Feature, Service } from '@heynixie/kernel';
import { defineFeature, done } from '@heynixie/kernel';
import type { RuleBody } from '@heynixie/rules';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock, toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixieConsent } from '../start/build-nixie-consent.ts';
import { ALWAYS_ASK } from '../start/constants.ts';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { buildMockActors } from '../start/test-utils/build-mock-actors.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';
import { makeStarterRules } from './make-starter-rules.ts';

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-starter-rules-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const deps = { clock: systemClock, ids: systemIDs, log: throwHookFailure };

  return {
    writeRules: async (bodies: readonly RuleBody[], alwaysAsk: readonly string[]) => {
      const written: unknown[] = [];

      const writing = makeStarterRules(
        bodies,
        alwaysAsk,
      )((_role, _operation, input) => {
        written.push(input);

        return Promise.resolve({
          kind: 'done',
          actionID: toTagged<ActionID>('action-1'),
          sources: [],
          value: null,
        });
      });

      const failure = await writing.then(() => null).catch((error: unknown) => error);

      return { failure, written };
    },
    install: async (rules: readonly RuleBody[]) => {
      const starterRules = await import('./build-nixie-starter-rules.ts');

      const shipped = spyOn(starterRules, 'buildNixieStarterRules').mockReturnValue(rules);

      stack.defer(() => {
        shipped.mockRestore();
      });

      const rootKeyPath = join(folder, 'root.key');

      writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

      return installNixieHost(
        { dataPath: join(folder, 'nixie.db'), rootKeyPath, homeZone: 'UTC' },
        deps,
      );
    },

    // What each named operation says it would do, asked of the installed operation itself in a
    // transaction of a nixie that runs. The kernel's own operations are in no feature.
    readImpacts: async (inputs: Readonly<Record<string, unknown>>) => {
      const declared = new Map<string, Feature['operations'][string]>();

      const impactSchema = z.object({ widensAccess: z.boolean() });
      const impacts: Record<string, boolean> = {};
      const kit = defineFeature<object>()({ name: 'probe', subjects: {}, migrations: [] });

      const probe = kit.feature({
        operations: {
          'probe.read': kit.operation({
            description: 'Reads the impact of other operations.',
            input: z.object({}),
            output: z.null(),
            impact: () => ({
              changesData: false,
              undoable: true,
              destinations: [],
              widensAccess: false,
            }),
            describe: () => ({ sentence: 'Read the impacts.', fields: [] }),
            apply: async (tx) => {
              for (const [name, input] of Object.entries(inputs)) {
                const operation = declared.get(name);

                invariant(operation !== undefined, `no feature installs ${name}`);

                // Each operation reads its own tables, which the type of the probe's tx doesn't name.
                const impact: unknown = await Reflect.apply(operation.impact, operation, [
                  input,
                  tx,
                ]);

                impacts[name] = impactSchema.parse(impact).widensAccess;
              }

              return done(null);
            },
          }),
        },
      });

      const store = await writeInstalledStore(folder);

      const started = await startTestNixie({
        config: { ...store, homeZone: 'UTC' },
        deps,
        add: () => ({ features: [probe], rows: { 'probe.read': ['you'] } }),

        // An impact may call a port of another feature, which runs only in the nixie that started.
        onBuilt: (nixie) => {
          const owners: readonly Feature[] = [
            ...nixie.plan.features,
            ...nixie.plan.services.flatMap((service: Service) => service.owner ?? []),
          ];

          for (const [name, operation] of owners.flatMap((owner) =>
            Object.entries(owner.operations),
          )) {
            declared.set(name, operation);
          }
        },
      });

      invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      const read = await started.nixie.you.actByName('probe.read', {});

      invariant(read.kind === 'done', `the probe ended ${JSON.stringify(read)}`);

      return impacts;
    },
  };
}

test.each<{ title: string; body: RuleBody; message: string }>([
  {
    title: 'allows what lets nixie do more',
    body: { name: 'open gate', ruling: 'allow', impact: { widensAccess: true } },
    message: 'the starter rule open gate would allow what lets nixie do more without asking you',
  },
  {
    title: 'names an effect that always asks',
    body: { name: 'seed orders', ruling: 'allow', effects: ['shed.order'] },
    message: 'the starter rule seed orders would allow shed.order without asking you',
  },
])('it refuses a starter rule that $title, and writes nothing', async (row) => {
  const ctx = setupTest();

  const wrote = await ctx.writeRules([row.body], ['shed.order']);

  expect(wrote).toStrictEqual({
    failure: expect.objectContaining({ name: 'StarterRuleError', message: row.message }),
    written: [],
  });
});

test('it writes a starter rule that denies an effect that always asks', async () => {
  const ctx = setupTest();
  const body: RuleBody = { name: 'no orders', ruling: 'deny', effects: ['shed.order'] };

  const wrote = await ctx.writeRules([body], ['shed.order']);

  expect(wrote).toStrictEqual({ failure: null, written: [{ kind: 'write', body }] });
});

test('it refuses to install a nixie that ships a rule that lifts a question', async () => {
  const ctx = setupTest();

  const installed = await ctx.install([
    { name: 'open gate', ruling: 'allow', impact: { widensAccess: true } },
  ]);

  expect(installed).toStrictEqual({
    kind: 'refused',
    reason: 'starter-rules',
    detail:
      'the starter rule open gate would allow what lets nixie do more without asking you, so the store stays staged. Keep the file and retry the install at a new path',
  });
});

test('it ships no rule that lifts a question', async () => {
  const ctx = setupTest();
  const shipped = buildNixieStarterRules(buildMockActors(), 'solver.example');

  const wrote = await ctx.writeRules(shipped, ALWAYS_ASK);

  expect({ failure: wrote.failure, count: wrote.written.length }).toStrictEqual({
    failure: null,
    count: shipped.length,
  });
});

test('it ships no rule that names an action which lets nixie do more, but for what the host does by rule alone', async () => {
  const ctx = setupTest();
  const actors = buildMockActors();

  const named = new Set(
    buildNixieStarterRules(actors, 'solver.example').flatMap((rule) =>
      rule.ruling === 'allow' ? (rule.effects ?? []) : [],
    ),
  );

  const inputs = {
    'reminders.cancel': { reminderID: 'reminder-1' },
    'reminders.skip': { reminderID: 'reminder-1' },
    'reminders.snooze': { reminderID: 'reminder-1', untilMs: 4_000_000_000_000 },
    'calls.ring': { reason: 'The beans need water.' },
    'calls.brief': { callID: 'call-1', text: 'The beans have water now.' },
    'calls.decline': { callID: 'call-1' },
    'calls.disconnect': {},
    'calls.hang-up': { callID: 'call-1' },
    'devices.enrol': { code: 'BEANS-PEAS1', name: 'Laptop' },
    'devices.issue-operator-code': {},
    'devices.revoke': { sessionID: 'session-1' },
    'devices.revoke-passkey': { passkeyID: 'passkey-1' },
    'rules.list': {},
    'rules.list-standing': {},
    'rules.end-mandate': { mandate: 'man_4k2' },
    'rules.take-back-grant': { grantActionID: 'action-1' },
    'log.export': { path: '/orchard.db' },
    'places.mark': { places: [{ place: 'seeds.example' }] },
    'places.remove': { placeID: 'place-1' },
    'memory.forget': { all: true },
    'tasks.create': { name: 'Tidy the notes', brief: 'Tidy the garden notes.' },
    'tasks.change': { taskID: 'task-1', actions: ['notebook_write'] },
    'tasks.message': { to: 'task-1', text: 'Start with the beans.' },
    'tasks.send': { to: 'task-1', text: 'Start with the beans.' },
    'tasks.stop': { taskID: 'task-1' },
    'agent.interrupt': { threadID: 'tasks/task-1' },
    'tasks.end': { reason: 'The beds are dug.' },
    'conversation.start-fresh': {},
    'coding.close': { codingID: 'coding-1' },
    'coding.disconnect': {},
    'coding.start': {
      name: 'Seed calculator',
      brief: 'Count the seeds.',
      repo: { url: 'https://code.example/garden/tools.git', ref: 'main' },
    },
    'coding.steer': { codingID: 'coding-1', text: 'Add a test.' },
    'coding.choose': { codingID: 'coding-1' },
    'coding.message': { codingID: 'coding-1', text: 'How far are you?' },
    'coding.stop': { codingID: 'coding-1' },
    'time.skip': { triggerID: 'trigger-1' },
    'time.postpone': { triggerID: 'trigger-1', until: 4_000_000_000_000 },
    'skills.write': { name: 'garden', files: [{ path: 'SKILL.md', text: 'Water at six.' }] },
    'skills.edit': { name: 'garden', base: '1', files: [] },
    'skills.retire': { name: 'garden', base: '1' },
    'skills.restore': { name: 'garden', version: '1' },
    'devices.sign-out': {},
    'screens.view': {},
    'screens.tap': { instanceID: 'instance-1', data: 'watered' },
    'screens.switch': { screenID: 'screen-1', isOn: false },
    'screens.remove': { screenID: 'screen-1' },
    'screens.show': { screenID: 'screen-1', markdown: 'Water the beans.' },
    'screens.set-idle': { screenID: 'screen-1', blocks: [] },
    'screens.set-layout': { screenID: 'screen-1', layout: { kind: 'full' } },
    'screens.place': { screenID: 'screen-1', region: 'main', instanceID: 'instance-1' },
    'screens.save-layout': { screenID: 'screen-1', name: 'Morning' },
    'screens.restore-layout': { screenID: 'screen-1', layoutID: 'layout-1' },
    'screens.preview': { screenID: 'screen-1' },
    'screens.preview-widget': { widgetID: 'widget-1' },
    'screens.write-widget': { name: 'Bean beds', files: [] },
    'screens.edit-widget': { widgetID: 'widget-1', revision: 1, changes: [] },
    'screens.publish-widget': { widgetID: 'widget-1', revision: 1 },
    'screens.add-instance': { widgetID: 'widget-1', name: 'North bed' },
    'screens.set-inputs': { instanceID: 'instance-1', inputs: {} },
    'screens.send-to-page': { instanceID: 'instance-1', data: 'watered' },
    'screens.retire': { widgetID: 'widget-1' },
    'screens.restore': { widgetID: 'widget-1' },
    'notebook.link': { fromNoteID: 'note-1', to: { noteID: 'note-2' }, reason: 'Same bed.' },
    'notebook.retire': { noteID: 'note-1' },
    'mail.disconnect': {},
    'mail.send': { to: ['sam@example.org'], subject: 'Saturday', text: 'Does 10 suit you?' },
    'texts.forget': { textID: 'text-1' },
    'texts.disconnect': {},
    'texts.send': { to: '+15550100001', body: 'The beans are in.' },
    'google.mail-label': { threadIDs: ['thread-1'], add: ['Seeds'] },
    'google.mail-draft': { to: ['sam@seeds.example'], subject: 'Beans', text: 'Are they in?' },
    'google.mail-send': { to: ['sam@seeds.example'], subject: 'Beans', text: 'Are they in?' },
    'google.remove-client': {},
    'google.calendar-create-event': {
      title: 'Dig the beds',
      start: '2027-03-14T09:00:00Z',
      end: '2027-03-14T10:00:00Z',
      guests: ['sam@seeds.example'],
    },
    'google.calendar-change-event': { eventID: 'event-1', title: 'Dig the far beds' },
    'google.calendar-cancel-event': { eventID: 'event-1' },
    'google.drive-create': { name: 'Bed plan', text: 'Beans by the wall.', as: 'text' },
    'google.drive-change': { fileID: 'file-1', text: 'Peas by the wall.' },
    'google.drive-edit-doc': {
      fileID: 'file-1',
      changes: [{ find: 'Peas', replace: 'Radishes' }],
    },
    'google.drive-edit-sheet': { fileID: 'file-1', range: 'B2', rows: [['Radishes']] },
    'computer.browser-open': { url: 'https://garden.example' },
    'computer.run': { command: 'ls' },
    'computer.write-file': { path: 'beds.txt', text: 'Beans.' },
    'computer.export-file': { path: 'beds.txt' },
    'computer.browser-close': { tabID: 't1' },
    'computer.hand-over': { reason: 'The seed shop wants a code.' },
    'computer.cancel-hand-over': {},
    'computer.take-back': {},
    'wallet.cancel': { purchaseID: 'pur_2k7m' },
    'wallet.mark-not-charged': { purchaseID: 'pur_2k7m' },
    'wallet.mark-paid': { purchaseID: 'pur_2k7m' },
    'vault.edit': { entryID: 'entry-1' },
    'vault.lock': { entryID: 'entry-1' },
    'images.draw': { prompt: 'A heron in a pond' },
    'images.forget': { imageID: 'image-1' },
    'images.disconnect': { provider: 'orchard' },
    'mcp.disconnect': { server: 'orchard' },
    'models.choose': { conversation: { provider: 'orchard', model: 'pine-1' } },
    'models.disconnect': { provider: 'orchard' },
    'models.keep-copies': { forHours: 2 },
    'models.set-model': {
      provider: 'orchard',
      id: 'pine-1',
      model: { contextWindow: 4096, efforts: [] },
    },
    'moments.remove-reflection': { momentID: 'moment-1', version: 1, reflectionID: 'reflection-1' },
    'notifications.push': { noticeID: 'notice-1', browserID: 'browser-1' },
    'notifications.send': { text: 'The beans have water now.' },
    'recordings.disconnect': {},
    'web.disconnect': {},
  };

  const impacts = await ctx.readImpacts(inputs);

  const widening = Object.entries(impacts)
    .filter(([, widensAccess]) => widensAccess)
    .map(([name]) => name);

  const excepted = buildNixieConsent(actors, {
    canTap: true,
    isPresent: () => true,
  }).widenByRule.flatMap((exception) => exception.operations);

  expect({
    // The kernel answers for its own two. An invitation is an effect of the calendar's changes, and
    // opening a page has the first of the computer's three. A click, with the others, a payment and each
    // of the vault's need an open page.
    unread: [...named].filter((name) => !(name in inputs)).toSorted(),
    refused: widening.filter((name) => !excepted.includes(name)),
    excepted,
  }).toStrictEqual({
    unread: [
      'computer.fetch',
      'computer.screen-act',
      'computer.send',
      'google.calendar-invite',
      'kernel.answer',
      'kernel.questions',
      'vault.change-password',
      'vault.sign-in',
      'vault.sign-up',
      'wallet.pay',
    ],
    refused: [],
    excepted: ['devices.issue-operator-code', 'places.mark', 'kernel.answer'],
  });
});
