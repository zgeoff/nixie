import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { buildMemoryTools, startMemoryStore } from '@heynixie/memory';
import { seedMemoryProposal, seedOrphanedMemoryProposal } from '@heynixie/memory/test-utils';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { defineTool } from '@heynixie/tools/definition';
import { z } from 'zod';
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

  const tools = {
    definitions: buildMemoryTools(memory, {
      clock: server.context.clock,
      ownerName: 'the owner',
      defaultZone: 'UTC',
    }),
  };

  return {
    log,
    context: server.context,
    tools,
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
    warn: () => warnUpgradedRules({ context: server.context, log, tools }, memory),
    warnWithTools: (definitions: readonly ToolDefinition[]) =>
      warnUpgradedRules({ context: server.context, log, tools: { definitions } }, memory),
  };
}

test('it names each allow rule whose * pattern covers addresses, and the missing install rule', async () => {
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

  expect(ctx.log).toHaveBeenNthCalledWith(
    1,
    'policy.rules_cover_addresses',
    { ruleIDs: 'allow-all-sends, allow-domain-sends', action: expect.any(String) },
    'warn',
  );

  expect(ctx.log).toHaveBeenNthCalledWith(
    2,
    'policy.package_installs_ask',
    { action: expect.any(String) },
    'warn',
  );

  expect(ctx.log).toHaveBeenNthCalledWith(
    3,
    'policy.memory_writes_ask',
    { action: expect.any(String) },
    'warn',
  );
});

test('it logs nothing when no rule has a * pattern and a rule allows installs', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      "  destinations: ['registry.npmjs.org']",
      'allow-memory-writes:',
      '  outcome: allow',
      '  tools: [memory.remember, memory.edit]',
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it names each task definition whose * destination covers addresses', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      'allow-memory-writes:',
      '  outcome: allow',
      '  tools: [memory.remember]',
    ].join('\n'),
  );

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

test('it leaves a rule for sites only out of the address rules, and still names the missing install rule', async () => {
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

  expect(ctx.log).toHaveBeenCalledTimes(2);

  expect(ctx.log).toHaveBeenNthCalledWith(
    1,
    'policy.package_installs_ask',
    { action: expect.any(String) },
    'warn',
  );
});

test('it names the missing memory rule, and lists each open memory proposal it lapses with no text', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    ['allow-package-installs:', '  outcome: allow', '  tools: [device.add_package]'].join('\n'),
  );

  await ctx.runSeed();

  const proposal = await ctx.writeProposal('Keeps a rowing boat at the lake');

  await ctx.warn();

  expect(ctx.log).toHaveBeenNthCalledWith(
    1,
    'policy.memory_writes_ask',
    { action: expect.any(String) },
    'warn',
  );

  expect(ctx.log).toHaveBeenNthCalledWith(
    2,
    'memory.proposals_lapsed',
    { proposals: `${proposal.shortID} remember`, action: expect.any(String) },
    'warn',
  );
});

test('it lists a lapsed proposal once, however many times the server starts', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    ['allow-memory-writes:', '  outcome: allow', '  tools: [memory.remember]'].join('\n'),
  );

  await ctx.runSeed();
  await ctx.writeProposal('Keeps a rowing boat at the lake');
  await ctx.warn();
  await ctx.warn();

  const lapsedCalls = ctx.log.mock.calls.filter(([event]) => event === 'memory.proposals_lapsed');

  expect(lapsedCalls).toHaveLength(1);
});

test('it lists a proposal again at the next start when the first start stopped before it lapsed it', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    ['allow-memory-writes:', '  outcome: allow', '  tools: [memory.remember]'].join('\n'),
  );

  await ctx.runSeed();

  const proposal = await ctx.writeProposal('Keeps a rowing boat at the lake');

  const stopped = new Error('the process stopped');

  const first = warnUpgradedRules(
    { context: ctx.context, log: ctx.log, tools: ctx.tools },
    { ...ctx.memory, lapseOpenProposals: () => Promise.reject(stopped) },
  );

  await first.catch(() => {});

  expect(first).rejects.toBe(stopped);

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

test('it logs nothing when an allow rule covers a memory write with a pattern starred in the middle', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      'allow-remembering:',
      '  outcome: allow',
      '  tools: [memory.*member]',
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it logs nothing when an allow rule names a tool whose declaration writes memory', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      'allow-merging:',
      '  outcome: allow',
      '  tools: [memory.merge]',
    ].join('\n'),
  );

  await ctx.runSeed();

  const merge = defineTool({
    name: 'memory.merge',
    description: 'Merges two notes into one.',
    input: z.strictObject({}),
    output: z.object({ status: z.string() }),
    declaration: {
      effects: ['memory_write'],
      destinations: [],
      amount: null,
      content: [],
      results: { status: 'owner_data' },
    },
    execution: 'direct',
    run: () => Promise.resolve({ status: 'ok', result: { status: 'merged' } }),
  });

  await ctx.warnWithTools([merge]);

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it logs each memory proposal it closed because its approval row was gone', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      'allow-memory-writes:',
      '  outcome: allow',
      '  effects: [memory_write]',
    ].join('\n'),
  );

  await ctx.runSeed();

  const proposal = await ctx.writeOrphanedProposal('Keeps a rowing boat at the lake');

  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith(
    'memory.proposals_closed',
    { proposalIDs: proposal.proposalID, action: expect.any(String) },
    'warn',
  );
});

test('it names the missing memory rule when the only memory rule allows recall', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      'allow-memory-reads:',
      '  outcome: allow',
      '  tools: [memory.recall]',
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith(
    'policy.memory_writes_ask',
    { action: expect.any(String) },
    'warn',
  );
});
