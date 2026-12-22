import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startMemoryStore } from '@heynixie/memory';
import { seedMemoryProposal, seedOrphanedMemoryProposal } from '@heynixie/memory/test-utils';
import { startTestServer } from '../test-utils/start-test-server';
import { warnUpgradedRules } from './warn-upgraded-rules';

async function setupTest() {
  const server = await startTestServer();

  const log = mock<(event: string, fields?: unknown, level?: string) => void>(() => {});

  const memory = await startMemoryStore({
    log: server.context.log,
    definitions: server.context.definitions,
    clock: server.context.clock,
    ownerName: 'the owner',
  });

  onTestFinished(() => memory.stop());

  const root = join(server.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  return {
    log,
    context: server.context,
    memory,
    writeProposal: (text: string) => seedMemoryProposal({ log: server.context.log }, { text }),
    writeOrphanedProposal: (text: string) =>
      seedOrphanedMemoryProposal({ log: server.context.log }, { text }),
    runSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log: server.context.log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
    writeRules: (text: string) => writeFile(join(root, 'rules', 'starter.yaml'), text),
    writeTask: async (id: string, yaml: string) => {
      await mkdir(join(root, 'tasks', id), { recursive: true });
      await writeFile(join(root, 'tasks', id, 'task.yaml'), yaml);
    },
    warn: () => warnUpgradedRules({ context: server.context, log }, memory),
  };
}

test('it names each allow rule whose * pattern covers addresses', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-all-sends:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['*']",
      'allow-domain-sends:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['*@example.org']",
      'allow-sam:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['sam@example.org']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith(
    'policy.rules_cover_addresses',
    { ruleIDs: 'allow-all-sends, allow-domain-sends', action: expect.any(String) },
    'warn',
  );
});

test('it logs nothing when no rule has a * pattern', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      "  destinations: ['registry.npmjs.org']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it names each task definition whose * destination covers addresses', async () => {
  const ctx = await setupTest();

  await ctx.writeTask(
    'tell-anyone',
    "name: Tell anyone\nbrief: Send the garden news.\ndestinations: ['*']\n",
  );

  await ctx.writeTask(
    'tell-the-club',
    "name: Tell the club\nbrief: Send the club news.\ndestinations: ['*@garden.example']\n",
  );

  await ctx.writeTask(
    'tell-sam',
    "name: Tell Sam\nbrief: Send Sam the news.\ndestinations: ['sam@example.org']\n",
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log.mock.calls).toStrictEqual([
    [
      'policy.tasks_cover_addresses',
      { definitionIDs: 'tell-anyone, tell-the-club', action: expect.any(String) },
      'warn',
    ],
  ]);
});

test('it leaves a rule for sites only out of the address rules', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-example-pages:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['https://example.test/*']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it lists each open memory proposal it lapses with no text', async () => {
  const ctx = await setupTest();

  await ctx.runSeed();

  const proposal = await ctx.writeProposal('Keeps a rowing boat at the lake');

  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith(
    'memory.proposals_lapsed',
    { proposals: `${proposal.shortID} remember`, action: expect.any(String) },
    'warn',
  );
});

test('it lists a lapsed proposal once, however many times the server starts', async () => {
  const ctx = await setupTest();

  await ctx.runSeed();
  await ctx.writeProposal('Keeps a rowing boat at the lake');
  await ctx.warn();
  await ctx.warn();

  const lapsedCalls = ctx.log.mock.calls.filter(([event]) => event === 'memory.proposals_lapsed');

  expect(lapsedCalls).toHaveLength(1);
});

test('it lists a proposal again at the next start when the first start stopped before it lapsed it', async () => {
  const ctx = await setupTest();

  await ctx.runSeed();

  const proposal = await ctx.writeProposal('Keeps a rowing boat at the lake');

  const stopped = new Error('the process stopped');

  const first = warnUpgradedRules(
    { context: ctx.context, log: ctx.log },
    { ...ctx.memory, lapseOpenProposals: () => Promise.reject(stopped) },
  );

  await first.catch(() => {});

  await expect(first).rejects.toBe(stopped);

  await ctx.warn();

  const lapsedCalls = ctx.log.mock.calls.filter(([event]) => event === 'memory.proposals_lapsed');

  expect(lapsedCalls).toStrictEqual([
    [
      'memory.proposals_lapsed',
      { proposals: `${proposal.shortID} remember`, action: expect.any(String) },
      'warn',
    ],
    [
      'memory.proposals_lapsed',
      { proposals: `${proposal.shortID} remember`, action: expect.any(String) },
      'warn',
    ],
  ]);
});

test('it logs each memory proposal it closed because its approval row was gone', async () => {
  const ctx = await setupTest();

  await ctx.runSeed();

  const proposal = await ctx.writeOrphanedProposal('Keeps a rowing boat at the lake');

  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith(
    'memory.proposals_closed',
    { proposalIDs: proposal.proposalID, action: expect.any(String) },
    'warn',
  );
});
