import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPathSource,
  mapRuleProposalRecord,
  runInForceSeed,
  runSeed,
  writeRuntimeRule,
} from '@heynixie/definitions';
import { buildTestTaskSeed, seedLegacyRuleProposal } from '@heynixie/definitions/test-utils';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildProposalsProjection } from '@heynixie/proposals';
import { createRouterClient } from '@orpc/server';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createHostRuleProcedures } from './create-host-rule-procedures';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-host-rules-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });

  const clock = createFakeClock({ startMs: Date.UTC(2026, 9, 16, 9, 0) });

  const writer = await startTestWriter({
    dataDir: directory,
    clock: { ...clock, sleep: () => Promise.resolve() },
  });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = {
    writer,
    deploymentKey,
    projections: [buildProposalsProjection([mapRuleProposalRecord])],
  };

  const tasks = buildTestTaskSeed();

  const definitions = {
    log,
    checkTaskStart: tasks.checkTaskStart,
    toolNames: tasks.toolNames,
    runSeed: () =>
      runSeed({
        tasks,
        log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
    inForceSeed: { log, buildPolicy: () => ({ rules: [], tools: [] }) },
    onSeeded: () => {},
    wakeExport: () => {},
  };

  const context = {
    log,
    clock,
    definitions: () => ({ snapshotHash: 'snapshot-a' }),
    runInForceSeed: () => runInForceSeed({ log, buildPolicy: () => ({ rules: [], tools: [] }) }),
  };

  return {
    root,
    context,
    client: createRouterClient(createHostRuleProcedures(context, () => definitions)),
    unstartedClient: createRouterClient(createHostRuleProcedures(context, () => null)),
    runSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
  };
}

test('#list shows each rule in force with its sentence, revision and origin', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'rules', 'shell.yaml'),
    'deny-shell:\n  outcome: deny\n  tools: [shell.run]\n',
  );

  await ctx.runSeed();

  const rules = await ctx.client.list();

  expect(rules).toStrictEqual([
    {
      ruleID: 'deny-shell',
      revision: 1,
      ruleHash: expect.any(String),
      sentence: expect.stringContaining('shell.run'),
      origin: 'definitions',
      changeID: null,
      lastFiredAt: null,
    },
  ]);
});

test("#conflicts shows nixie's version, the repo's version and the base of each conflict", async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'rules', 'mail.yaml'),
    'ask-mail:\n  outcome: ask\n  tools: [mail.send]\n',
  );

  await ctx.runSeed();

  const change = await writeRuntimeRule(ctx.context, {
    ruleID: 'ask-mail',
    rule: { outcome: 'ask', tools: ['mail.send', 'mail.reply'] },
    changedBy: 'nixie',
    reason: 'Replies need the same check.',
  });

  await writeFile(
    join(ctx.root, 'rules', 'mail.yaml'),
    'ask-mail:\n  outcome: deny\n  tools: [mail.send]\n',
  );

  await ctx.runSeed();

  const conflicts = await ctx.client.conflicts();

  expect(conflicts).toStrictEqual([
    {
      ruleID: 'ask-mail',
      changeID: change.changeID,
      nixie: { ruleHash: expect.any(String), sentence: expect.stringContaining('mail.reply') },
      repo: { ruleHash: expect.any(String), sentence: expect.stringContaining('mail.send') },
      base: { ruleHash: expect.any(String), sentence: expect.stringContaining('mail.send') },
      changedBy: 'nixie',
      reason: 'Replies need the same check.',
      changedAt: new Date(Date.UTC(2026, 9, 16, 9, 0)),
    },
  ]);
});

test("#resolve puts the repo's version in force when you keep the repo's", async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'rules', 'mail.yaml'),
    'ask-mail:\n  outcome: ask\n  tools: [mail.send]\n',
  );

  await ctx.runSeed();

  const change = await writeRuntimeRule(ctx.context, {
    ruleID: 'ask-mail',
    rule: { outcome: 'ask', tools: ['mail.send', 'mail.reply'] },
    changedBy: 'nixie',
    reason: 'Replies need the same check.',
  });

  await writeFile(
    join(ctx.root, 'rules', 'mail.yaml'),
    'ask-mail:\n  outcome: deny\n  tools: [mail.send]\n',
  );

  await ctx.runSeed();

  const resolved = await ctx.client.resolve({ ruleID: 'ask-mail', keep: 'repo' });
  const rules = await ctx.client.list();

  expect(resolved).toStrictEqual({ ruleID: 'ask-mail', changeID: change.changeID, keep: 'repo' });

  expect(rules.map((rule) => [rule.ruleID, rule.origin])).toStrictEqual([
    ['ask-mail', 'definitions'],
  ]);
});

test('#resolve refuses a rule with no conflict as not found', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await ctx.runSeed();

  const resolved = ctx.client.resolve({ ruleID: 'ask-mail', keep: 'nixie' });

  await Promise.allSettled([resolved]);

  await expect(resolved).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('#resolve refuses with DEFINITIONS_NOT_STARTED before the definitions start', async () => {
  const ctx = await setupTest();

  const resolved = ctx.unstartedClient.resolve({ ruleID: 'ask-mail', keep: 'nixie' });

  await Promise.allSettled([resolved]);

  await expect(resolved).rejects.toMatchObject({ code: 'DEFINITIONS_NOT_STARTED' });
});

test('#proposals.list shows a pending rule change proposal with the sentence of each version', async () => {
  const ctx = await setupTest();

  await seedLegacyRuleProposal(ctx.context.log, {
    changes: [
      {
        ruleID: 'allow-web',
        before: null,
        after: { hash: 'h-web', sentence: 'Allow web.fetch.' },
        fields: [],
      },
    ],
    effectChanges: [],
  });

  const proposals = await ctx.client.proposals.list();

  expect(proposals).toStrictEqual([
    {
      proposalID: 'legacy-proposal',
      changes: [
        {
          ruleID: 'allow-web',
          before: null,
          after: { ruleHash: 'h-web', sentence: 'Allow web.fetch.' },
        },
      ],
      effectChanges: [],
      createdAt: new Date(Date.UTC(2026, 9, 16, 9, 0)),
      lapseAt: expect.any(Date),
    },
  ]);
});

test('#proposals.list shows the condition of each version of a rule, so a change of the condition alone reads', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'rules', 'mail.yaml'),
    [
      'allow-term-mail:',
      '  outcome: allow',
      '  tools: [mail.send]',
      '  cel: now.getHours("Europe/London") < 17',
      '  note: Term mail goes out in the working day.',
      '',
    ].join('\n'),
  );

  await ctx.runSeed();

  const [before] = await ctx.client.list();

  invariant(before, 'the seed put the rule in force');

  await writeRuntimeRule(ctx.context, {
    ruleID: 'allow-term-mail',
    rule: {
      outcome: 'allow',
      tools: ['mail.send'],
      cel: 'now.getHours("UTC") < 12',
      note: 'Term mail goes out in the morning.',
    },
    changedBy: 'nixie',
    reason: 'Mail goes out earlier.',
  });

  const [after] = await ctx.client.list();

  invariant(after, 'the runtime rule is in force');

  await seedLegacyRuleProposal(ctx.context.log, {
    changes: [
      {
        ruleID: 'allow-term-mail',
        before: { hash: before.ruleHash, sentence: before.sentence },
        after: { hash: after.ruleHash, sentence: after.sentence },
        fields: [],
      },
    ],
    effectChanges: [],
  });

  const [proposal] = await ctx.client.proposals.list();

  expect(proposal?.changes).toStrictEqual([
    {
      ruleID: 'allow-term-mail',
      before: {
        ruleHash: before.ruleHash,
        sentence: before.sentence,
        condition: {
          note: 'Term mail goes out in the working day.',
          noteBy: 'you',
          words: 'the hour in Europe/London is before 17',
          source: 'now.getHours("Europe/London") < 17',
        },
      },
      after: {
        ruleHash: after.ruleHash,
        sentence: after.sentence,
        condition: {
          note: 'Term mail goes out in the morning.',
          noteBy: 'you',
          words: 'the hour in UTC is before 12',
          source: 'now.getHours("UTC") < 12',
        },
      },
    },
  ]);
});

test('#proposals.approve closes the proposal', async () => {
  const ctx = await setupTest();
  const proposal = await seedLegacyRuleProposal(ctx.context.log);

  await ctx.client.proposals.approve({ proposalID: proposal.proposalID });

  const proposals = await ctx.client.proposals.list();

  expect(proposals).toStrictEqual([]);
});

test('#proposals.reject closes the proposal with your reason', async () => {
  const ctx = await setupTest();
  const proposal = await seedLegacyRuleProposal(ctx.context.log);

  const rejected = await ctx.client.proposals.reject({
    proposalID: proposal.proposalID,
    reason: 'Not this week.',
  });

  const proposals = await ctx.client.proposals.list();

  expect({ rejected, proposals }).toStrictEqual({
    rejected: { proposalID: proposal.proposalID },
    proposals: [],
  });
});

test('#proposals.approve refuses a proposal it has no record of as not found', async () => {
  const ctx = await setupTest();

  const approved = ctx.client.proposals.approve({ proposalID: 'p-missing' });

  await Promise.allSettled([approved]);

  await expect(approved).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('#proposals.reject refuses a proposal you answered as closed', async () => {
  const ctx = await setupTest();
  const proposal = await seedLegacyRuleProposal(ctx.context.log);

  await ctx.client.proposals.approve({ proposalID: proposal.proposalID });

  const rejected = ctx.client.proposals.reject({
    proposalID: proposal.proposalID,
    reason: 'Not this week.',
  });

  await Promise.allSettled([rejected]);

  await expect(rejected).rejects.toMatchObject({ code: 'PROPOSAL_CLOSED' });
});

test('#proposals.list shows an effect removal that no rule change comes with', async () => {
  const ctx = await setupTest();

  await seedLegacyRuleProposal(ctx.context.log, {
    effectChanges: [{ tool: 'mail.draft', remove: ['send'] }],
  });

  const proposals = await ctx.client.proposals.list();

  expect(proposals).toStrictEqual([
    {
      proposalID: 'legacy-proposal',
      changes: [],
      effectChanges: [
        { tool: 'mail.draft', remove: ['send'], sentence: expect.stringContaining('send') },
      ],
      createdAt: new Date(Date.UTC(2026, 9, 16, 9, 0)),
      lapseAt: expect.any(Date),
    },
  ]);
});
