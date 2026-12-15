import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIdentitySeeder, buildTestClient, startTestAPI } from '@heynixie/api/test-utils';
import { readLiveAddressRefs, readOwnerAddress } from '@heynixie/connections/runtime';
import { googleScopes, startGoogleConnections } from '@heynixie/connections/test-utils';
import type { SelfPlacesReader } from '@heynixie/definitions';
import {
  createPathSource,
  readDefinitionsInForce,
  readSnapshotPolicy,
  runInForceSeed,
  runSeed,
} from '@heynixie/definitions';
import {
  buildTestTaskSeed,
  seedLegacyRulesSnapshot,
  seedTaskVersions,
} from '@heynixie/definitions/test-utils';
import { writeRecords } from '@heynixie/log/records';
import { buildActionProposalInput } from '@heynixie/policy/action';
import type { PolicyCall } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { buildPolicyCall } from '@heynixie/policy/test-utils';
import { createConversationTask } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { startTestLog } from '../test-utils/start-test-log';
import { makeServerDecisions } from './make-server-decisions';

function setupTest() {
  return {
    startMailDecisions: async (role: string | null = '@self') => {
      const dataDir = await mkdtemp(join(tmpdir(), 'nixie-decisions-'));

      onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

      const log = await startTestLog(dataDir);

      onTestFinished(() => log.writer.stop());

      const root = join(dataDir, 'definitions');

      await mkdir(root);
      await writeFile(join(root, 'nixie.yaml'), 'format: 7\n');
      await writeFile(join(root, 'persona.md'), '# Persona\n');
      await mkdir(join(root, 'rules'));

      const rule =
        role === null
          ? 'allow-sends:\n  outcome: allow\n  effects: [send]\n'
          : `allow-sends:\n  outcome: allow\n  effects: [send]\n  destinations: ['@known', '${role}', '@task']\n`;

      await writeFile(join(root, 'rules', 'allow-sends.yaml'), rule);

      const declaration = {
        effects: ['send' as const],
        destinations: ['to'],
        amount: null,
        content: ['body'],
        results: {},
      };

      const accounts = new Map<string, string>();

      const decide = makeServerDecisions({
        assistantEmail: 'inbox@example.org',
        log,
        readOwnerAddress: (reference) => Promise.resolve(accounts.get(reference) ?? null),
      })(() => declaration);

      const google = await startGoogleConnections({ sharedLog: { log, dataDir } });

      const decideLive = makeServerDecisions({
        log,
        readOwnerAddress: (reference) => readOwnerAddress(log, reference),
      })(() => declaration);

      const runSnapshot = async (readSelfPlaces: SelfPlacesReader) => {
        const seeded = await runSeed({
          tasks: buildTestTaskSeed(),
          log,
          source: createPathSource({ directory: root }),
          buildPolicy: () => ({ rules: [], tools: [] }),
          readSelfPlaces,
        });

        invariant(seeded.inForce);

        return seeded.inForce.snapshotHash;
      };

      return {
        root,
        accounts,
        google,
        runSnapshot: () => runSnapshot(() => Promise.resolve([...accounts.keys()])),

        // marks each stored snapshot as one that a release before listed the allow rules it read as
        // the 3 keywords
        listLegacyRules: () => seedLegacyRulesSnapshot(log.writer.db, ['allow-sends']),
        writeLaterPersona: () => writeFile(join(root, 'persona.md'), '# A later persona\n'),
        runLiveSnapshot: () => runSnapshot(readLiveAddressRefs),
        createJobVersion: async (destinations: readonly string[]) => {
          const [seeded] = await seedTaskVersions(log.writer, [
            {
              definitionID: 'water-the-tomatoes',
              name: 'Water the tomatoes',
              brief: 'Tell Sam when the tomatoes need water.',
              destinations,
            },
          ]);

          invariant(seeded, 'the version is stored');

          return seeded.definitionHash;
        },
        decideJobMail: (snapshot: string, to: string, definitionHash: string) =>
          decide(
            buildPolicyCall({
              context: 'task',
              definitionID: 'water-the-tomatoes',
              definitionHash,
              args: { to },
              destinations: [{ value: to }],
              snapshot,
            }),
          ),
        decideMail: (snapshot: string, to: string) =>
          decide(
            buildPolicyCall({
              args: { to },
              destinations: [{ value: to }],
              snapshot,
            }),
          ),
        readLiveOutcomes: (snapshot: string, addresses: readonly string[]) =>
          Promise.all(
            addresses.map(async (to) => {
              const decided = await decideLive(
                buildPolicyCall({
                  args: { to },
                  destinations: [{ value: to }],
                  snapshot,
                }),
              );

              return decided.decision.outcome;
            }),
          ),
      };
    },

    startAlwaysAllow: async () => {
      const api = await startTestAPI();

      await createConversationTask(api.context);

      const root = join(api.dataDir, 'definitions');

      await mkdir(root, { recursive: true });
      await writeFile(join(root, 'nixie.yaml'), 'format: 3\n');
      await writeFile(join(root, 'persona.md'), '# Persona\n');

      await runSeed({
        tasks: buildTestTaskSeed(),
        log: api.context.log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      });

      const decide = makeDecisionPoint({
        findDeclaration: (tool) =>
          tool === 'test.send'
            ? {
                effects: ['send'],
                destinations: ['to'],
                amount: null,
                content: ['body'],
                results: { delivered: 'untrusted' },
              }
            : null,
        readInputs: async (snapshot) => {
          const read = await readSnapshotPolicy(api.context.log.writer.db, snapshot);

          return { rules: read.rules, places: [], tools: read.tools };
        },
        readTaskDestinations: () => Promise.resolve([]),
      });

      return {
        api,
        seed: buildIdentitySeeder(api),
        buildClient: (token: string) => buildTestClient(api.url, token),
        runInForceSeed: () =>
          runInForceSeed({ log: api.context.log, buildPolicy: () => ({ rules: [], tools: [] }) }),
        decideSend: async (body: string) => {
          const inForce = await readDefinitionsInForce(api.context.log.writer.db);

          invariant(inForce, 'the seed put definitions in force');

          const call: PolicyCall = {
            tool: 'test.send',
            toolList: ['test.send'],
            context: 'conversation',
            definitionID: null,
            args: { to: 'harbour-office@example.org', body },
            destinations: [{ value: 'harbour-office@example.org' }],
            sources: ['owner'],
            at: api.clock.now(),
            turnMessageSequence: null,
            snapshot: inForce.snapshotHash,
          };

          return decide(call);
        },
      };
    },
  };
}

test("it allows each snapshot only its own address of a connection that a renewal moved, and neither once it's forgotten", async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  await ctx.google.connect('code-work');

  const before = await ctx.runLiveSnapshot();
  const [listed] = await ctx.google.connections.list();

  ctx.google.google.accounts.set('code-renamed', {
    sub: 'sub-work',
    email: 'renamed@example.test',
    scopes: googleScopes,
    hasRefreshToken: true,
  });

  await ctx.google.connect('code-renamed', listed?.connection ?? null);

  const after = await ctx.runLiveSnapshot();

  const addresses = ['work@example.test', 'renamed@example.test'];

  const renewed = {
    before: await ctx.readLiveOutcomes(before, addresses),
    after: await ctx.readLiveOutcomes(after, addresses),
  };

  await ctx.google.connections.forgetConnection(listed?.connection ?? '');

  const forgotten = {
    before: await ctx.readLiveOutcomes(before, addresses),
    after: await ctx.readLiveOutcomes(after, addresses),
  };

  expect({ renewed, forgotten }).toStrictEqual({
    renewed: { before: ['allow', 'ask'], after: ['ask', 'allow'] },
    forgotten: { before: ['ask', 'ask'], after: ['ask', 'ask'] },
  });
});

test('it allows a mail to an address that is you with no card, whatever its case', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  ctx.accounts.set('account-1', 'Me@Example.org');

  const snapshot = await ctx.runSnapshot();
  const policy = await ctx.decideMail(snapshot, 'me@example.org');

  expect(policy.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-sends' },
    destinations: [{ value: 'me@example.org' }],
  });
});

test('it allows a mail to an unmarked address by an allow rule with no destinations, on a deployment whose previous snapshot listed it as an old rule', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions(null);

  await ctx.runSnapshot();
  await ctx.listLegacyRules();
  await ctx.writeLaterPersona();

  const snapshot = await ctx.runSnapshot();
  const policy = await ctx.decideMail(snapshot, 'stranger@example.org');

  expect(policy.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-sends' },
  });
});

test('it asks for a mail to an address that nothing names', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  ctx.accounts.set('account-1', 'Me@Example.org');

  const snapshot = await ctx.runSnapshot();
  const policy = await ctx.decideMail(snapshot, 'stranger@example.org');

  expect(policy.decision.outcome).toBe('ask');
});

test('it asks for a mail to an account connected after the snapshot of the call', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();
  const snapshot = await ctx.runSnapshot();

  ctx.accounts.set('account-1', 'me@example.org');

  const policy = await ctx.decideMail(snapshot, 'me@example.org');

  expect(policy.decision.outcome).toBe('ask');
});

test('it allows a mail to an account connected before the next snapshot', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  await ctx.runSnapshot();

  ctx.accounts.set('account-1', 'me@example.org');

  const snapshot = await ctx.runSnapshot();
  const policy = await ctx.decideMail(snapshot, 'me@example.org');

  expect(policy.decision.outcome).toBe('allow');
});

test('it asks for a mail to an account whose connection was forgotten, under the same snapshot', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  ctx.accounts.set('account-1', 'me@example.org');

  const snapshot = await ctx.runSnapshot();

  ctx.accounts.delete('account-1');

  const policy = await ctx.decideMail(snapshot, 'me@example.org');

  expect(policy.decision.outcome).toBe('ask');
});

test('it asks for a mail to an account forgotten after a decision under the same snapshot allowed one', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  ctx.accounts.set('account-1', 'me@example.org');

  const snapshot = await ctx.runSnapshot();
  const allowed = await ctx.decideMail(snapshot, 'me@example.org');

  ctx.accounts.delete('account-1');

  const policy = await ctx.decideMail(snapshot, 'me@example.org');

  expect([allowed.decision.outcome, policy.decision.outcome]).toStrictEqual(['allow', 'ask']);
});

test('it allows the next matching send with no prompt once you answer an ask with always allow', async () => {
  const base = setupTest();

  const ctx = await base.startAlwaysAllow();
  const laptop = await ctx.seed.identity({ deviceName: 'laptop' });

  const client = ctx.buildClient(laptop.token);

  const asked = await ctx.decideSend('The mooring fee is paid.');

  invariant(asked.decision.cause, 'the first send to an unknown destination asks');

  await writeRecords(ctx.api.context.log, [
    buildActionProposalInput({
      definitions: ctx.api.context.definitions(),
      thread: 'conversation',
      callSequence: 1,
      tool: 'test.send',
      effects: ['send'],
      cause: asked.decision.cause,
      input: { to: 'harbour-office@example.org', body: 'The mooring fee is paid.' },
      destinations: [{ value: 'harbour-office@example.org' }],
      content: ['body'],
    }).record,
  ]);

  const listed = await client.approvals.listItems();

  const [item] = listed.items;

  invariant(item, 'the ask lists as a proposal');

  await client.approvals.answerProposal({
    proposalID: item.proposal.proposalID,
    actionHash: item.proposal.actionHash,
    choice: 'always_allow',
    ruleHash: item.proposal.ruleHash ?? 'missing',
    clientActionID: crypto.randomUUID(),
  });

  await ctx.runInForceSeed();

  const next = await ctx.decideSend('The winter berth is booked.');

  expect({ asked: asked.decision.outcome, next: next.decision.outcome }).toStrictEqual({
    asked: 'ask',
    next: 'allow',
  });
});

test('it allows a job run a mail to a destination its definition lists, with no prompt', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();
  const snapshot = await ctx.runSnapshot();
  const hash = await ctx.createJobVersion(['sam@example.org']);
  const policy = await ctx.decideJobMail(snapshot, 'sam@example.org', hash);

  expect(policy.decision).toMatchObject({
    outcome: 'allow',
    rule: { id: 'allow-sends' },
    destinations: [{ value: 'sam@example.org' }],
  });
});

test('it allows a job run an email address that a bare wildcard in its definition lists', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();
  const snapshot = await ctx.runSnapshot();
  const hash = await ctx.createJobVersion(['*']);
  const policy = await ctx.decideJobMail(snapshot, 'sam@example.org', hash);

  expect(policy.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-sends' } });
});

test('it asks a job run for a destination that its definition leaves out', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();
  const snapshot = await ctx.runSnapshot();
  const hash = await ctx.createJobVersion(['sam@example.org']);
  const policy = await ctx.decideJobMail(snapshot, 'kim@example.org', hash);

  expect([policy.decision.outcome, policy.decision.stage]).toStrictEqual(['ask', 9]);
});

test('it asks the conversation for a destination that a job definition lists', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();
  const snapshot = await ctx.runSnapshot();

  await ctx.createJobVersion(['sam@example.org']);

  const policy = await ctx.decideMail(snapshot, 'sam@example.org');

  expect([policy.decision.outcome, policy.decision.stage]).toStrictEqual(['ask', 9]);
});

test('it asks the conversation for a number that a skill in force names', async () => {
  const base = setupTest();

  const ctx = await base.startMailDecisions();

  await mkdir(join(ctx.root, 'skills', 'depot-texts'), { recursive: true });

  await writeFile(
    join(ctx.root, 'skills', 'depot-texts', 'SKILL.md'),
    '---\nname: depot-texts\ndescription: Texts the depot about a parcel.\n---\nText +61455555555 with the parcel code.\n',
  );

  const snapshot = await ctx.runSnapshot();
  const policy = await ctx.decideMail(snapshot, '+61455555555');

  expect([policy.decision.outcome, policy.decision.stage]).toStrictEqual(['ask', 9]);
});

test.each([
  { role: '@owner', owner: 'allow', assistant: 'ask' },
  { role: '@self', owner: 'allow', assistant: 'ask' },
  { role: '@assistant', owner: 'ask', assistant: 'allow' },
])('it limits $role to the matching mailbox', async (row) => {
  const ctx = await setupTest().startMailDecisions(row.role);

  ctx.accounts.set('work', 'desk@example.org');

  const snapshot = await ctx.runSnapshot();
  const owner = await ctx.decideMail(snapshot, 'desk@example.org');
  const assistant = await ctx.decideMail(snapshot, 'INBOX@example.org');
  const other = await ctx.decideMail(snapshot, 'other@example.org');

  expect([
    owner.decision.outcome,
    assistant.decision.outcome,
    other.decision.outcome,
  ]).toStrictEqual([row.owner, row.assistant, 'ask']);
});
