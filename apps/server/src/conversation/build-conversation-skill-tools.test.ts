import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildActionQueue } from '@heynixie/actions';
import { createTestStep } from '@heynixie/actions/test-utils';
import { startTestRules } from '@heynixie/api/test-utils';
import type { MandateInput } from '@heynixie/definitions';
import {
  createPathSource,
  readDefinitionsInForce,
  readSnapshotPolicy,
} from '@heynixie/definitions';
import { buildStubDefinitionsRepo, buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { DecisionPoint, EffectDeclaration } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { readProposal } from '@heynixie/proposals';
import { buildSkillTools } from '@heynixie/skills';
import { buildStepRunID } from '@heynixie/tasks/runner';
import type { StartedClaim } from '@heynixie/tasks/task';
import { buildTestRunSettings, buildTestTaskRunners } from '@heynixie/tasks/test-utils';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runDefinitionsSeed } from '../definition/run-definitions-seed';
import { fillDefinitionSections } from '../feature/fill-definition-sections';
import type { SeedParts } from '../seed/run-queued-seed';
import { createServerContext } from '../server/create-server-context';
import { startTestLog } from '../test-utils/start-test-log';
import { buildStartState } from '../utils/build-start-state';
import { buildConversationSkillTools } from './build-conversation-skill-tools';

function setupTest() {
  return {
    startSkillRegistry: async () => {
      const stack = new AsyncDisposableStack();

      onTestFinished(() => stack.disposeAsync());

      const dataDir = await mkdtemp(join(tmpdir(), 'nixie-conversation-skills-'));

      stack.defer(() => rm(dataDir, { recursive: true, force: true }));

      const log = await startTestLog(dataDir);

      stack.defer(() => log.writer.stop());

      const root = join(dataDir, 'definitions');

      const context = await createServerContext(log.writer, log.deploymentKey, {
        bodyFieldReaders: [],
        runSettings: buildTestRunSettings(),
        taskRunLimits: { turns: 25, dollars: 2 },
        defaultZone: 'Europe/Lisbon',
        features: [],
        runners: buildTestTaskRunners(),
      });

      const parts: SeedParts = {
        config: {},
        context: context.apiContext,
        source: createPathSource({ directory: root }),
        tasks: buildTestTaskSeed(),
        buildPolicy: () => ({ rules: [], tools: [] }),
        inForce: context.inForce,
        state: buildStartState({ isReady: true, reason: null }),
        log: () => {},
      };

      const skillContext = {
        log: context.apiContext.log,
        clock: createFakeClock({ startMs: 0 }),
        readInForce: () => context.inForce.read(),
        runInForceSeed: () => Promise.resolve(),
      };

      const registry = buildToolRegistry(
        buildConversationSkillTools(skillContext, null),
        testToolTextValues,
      );

      const call = (tool: string, input: JSONObject) => {
        const entry = registry.findTool(tool);

        invariant(entry);

        return entry.definition.run(
          { callID: 'call-1', tool, input, toolUseID: null },
          {
            callSequence: 1,
            run: {
              runID: 'run-1',
              thread: 'conversation',
              tools: [],
              model: { model: 'test-model', profile: 'standard' },
            },
          },
        );
      };

      return {
        call,
        root,
        parts,
        registry,
        skillContext,
        definitionsRepo: buildStubDefinitionsRepo(root),
      };
    },

    startSkillWrites: async () => {
      const rules = await startTestRules();

      const startMandate = async (input: MandateInput) => {
        const proposed = await rules.proposeMandate(input);

        invariant(proposed.status === 'proposed', 'the mandate was proposed');

        const row = await readProposal(rules.log.writer.db, proposed.proposalID);

        invariant(row, 'the proposal opened a row');

        await rules.answer(proposed.proposalID, 'approve');
      };

      const runWrite = async (
        input: JSONObject,
        makeDecide: (findDeclaration: (tool: string) => EffectDeclaration | null) => DecisionPoint,
      ) => {
        const inForce = await readDefinitionsInForce(rules.log.writer.db);

        const registry = buildToolRegistry(
          buildSkillTools({
            log: rules.log,
            clock: rules.clock,
            readInForce: () => inForce,
            runInForceSeed: async () => {
              await rules.runInForceSeed();
            },
            readSkillList: () => [],
          }),
          testToolTextValues,
        );

        const decide = makeDecide(
          (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        );

        return runToolCall(
          { tool: 'skill.write', input, toolUseID: null },
          {
            runID: 'run-1',
            thread: 'conversation',
            tools: ['skill.write'],
            model: { model: 'model-a', profile: 'chat-direct' },
          },
          {
            registry,
            decide,
            log: rules.log,
            definitions: () => ({ snapshotHash: inForce?.snapshotHash ?? '' }),
            queue: {
              enqueue: () => Promise.reject(new Error('skill.write runs direct')),
              readRepeat: () => Promise.resolve(null),
              readOpenRepeat: () => Promise.resolve(null),
              readOpenAsk: () => Promise.resolve(null),
              waitForOutcome: () => Promise.resolve(null),
            },
            queuedWaitMs: 1000,
          },
        );
      };

      const sendMail: ToolDefinition = defineTool({
        name: 'mail.send',
        description: 'Sends a mail.',
        input: z.looseObject({ to: z.string() }),
        output: z.looseObject({}),
        execution: 'queued',
        declaration: {
          effects: ['send'],
          destinations: ['to'],
          amount: null,
          content: [],
          results: {},
        },
        run: () => Promise.reject(new Error('mail.send runs as an action, never inside the turn')),
      });

      const bridge = buildActionQueue(rules.context, { ownerName: 'the owner' });

      const callMailSend = (claim: StartedClaim, to: string) => {
        const registry = buildToolRegistry([sendMail], testToolTextValues);

        const decide = makeDecisionPoint({
          findDeclaration: (tool) => registry.findTool(tool)?.definition.declaration ?? null,
          readInputs: async (snapshot) => {
            const read = await readSnapshotPolicy(rules.log.writer.db, snapshot);

            return { rules: read.rules, places: [], tools: read.tools };
          },
          readTaskDestinations: () => Promise.resolve([]),
        });

        return runToolCall(
          { tool: 'mail.send', input: { to }, toolUseID: 'toolu_1' },
          {
            runID: 'run-2',
            thread: claim.lease.workID,
            tools: ['mail.send'],
            model: { model: 'model-a', profile: 'chat-direct' },
            stepRunID: buildStepRunID(claim),
          },
          {
            registry,
            decide,
            log: rules.log,
            definitions: rules.context.definitions,
            queue: bridge.queue,
            queuedWaitMs: 1000,
          },
        );
      };

      return {
        ...rules,
        startMandate,
        callMailSend,
        readActionProposalCount: async () => {
          const entries = await readRecords(rules.log, {
            afterSequence: 0,
            kinds: ['policy.action_proposed'],
          });

          return entries.length;
        },

        // decides each call from the snapshot in force, which holds the mandates' rules
        writeSkill: (input: JSONObject) =>
          runWrite(input, (findDeclaration) =>
            makeDecisionPoint({
              findDeclaration,
              readInputs: async (snapshot) => {
                const read = await readSnapshotPolicy(rules.log.writer.db, snapshot);

                return { rules: read.rules, places: [], tools: read.tools };
              },
              readTaskDestinations: () => Promise.resolve([]),
            }),
          ),
        writeSkillUnderStarterRules: (input: JSONObject) =>
          runWrite(input, (findDeclaration) => readStarterDecisionPoint(findDeclaration)),
        readSkillNamesInForce: async () => {
          const inForce = await readDefinitionsInForce(rules.log.writer.db);

          return inForce?.skills.map((skill) => skill.name) ?? [];
        },
        readRecordKinds: async (kinds: readonly 'skills.write_applied'[]) => {
          const entries = await readRecords(rules.log, { afterSequence: 0, kinds: [...kinds] });

          return entries.map((entry) => entry.record.kind);
        },
      };
    },
  };
}

test('it serves skill.vendor when the deployment exports to a definitions repo', async () => {
  const base = setupTest();

  const ctx = await base.startSkillRegistry();

  const tools = buildConversationSkillTools(ctx.skillContext, {
    source: {
      label: 'Example host',
      exampleRepository: 'https://git.example/example/skills',
      refuseRepository: () => null,
      readSkill: () => Promise.resolve({ status: 'refused', reason: 'no read in this test' }),
    },
    repo: ctx.definitionsRepo,
  });

  expect(tools.map((tool) => tool.name)).toContain('skill.vendor');
});

test('it leaves skill.vendor out when the deployment exports nowhere', async () => {
  const base = setupTest();

  const ctx = await base.startSkillRegistry();

  const tools = buildConversationSkillTools(ctx.skillContext, null);

  expect(tools.map((tool) => tool.name)).not.toContain('skill.vendor');
});

test("it reads a skill on the conversation's list for the conversation", async () => {
  const base = setupTest();

  const ctx = await base.startSkillRegistry();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await runDefinitionsSeed(ctx.parts);

  const read = ctx.registry.findTool('skill.read');

  invariant(read);

  const outcome = await read.definition.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toMatchObject({ status: 'ok', result: { text: '# Tides\n' } });
});

test('it reads the selected widget skill by its qualified name', async () => {
  const base = setupTest();

  fillDefinitionSections({ devices: {} });

  const ctx = await base.startSkillRegistry();

  const name = 'devices:widgets';

  await mkdir(ctx.root);
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await runDefinitionsSeed(ctx.parts);

  const version = ctx.skillContext.readInForce()?.skills[0]?.skillHash;

  invariant(version !== undefined);

  const read = await ctx.call('skill.read', { name });

  expect(read).toStrictEqual({
    status: 'ok',
    result: { skill: name, version, text: expect.stringContaining('window.nixie'), files: [] },
    skillSighting: { name, skillHash: version },
  });
});

test('it refuses skill.edit on a bundled skill', async () => {
  const base = setupTest();

  fillDefinitionSections({ devices: {} });

  const ctx = await base.startSkillRegistry();

  const name = 'devices:widgets';

  await mkdir(ctx.root);
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await runDefinitionsSeed(ctx.parts);

  const version = ctx.skillContext.readInForce()?.skills[0]?.skillHash;

  invariant(version !== undefined);

  const outcome = await ctx.call('skill.edit', { name, version, append: 'An extra step.' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'devices:widgets is a read-only module skill.',
  });
});

test('it refuses skill.write on a bundled skill', async () => {
  const base = setupTest();

  fillDefinitionSections({ devices: {} });

  const ctx = await base.startSkillRegistry();

  const name = 'devices:widgets';

  await mkdir(ctx.root);
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await runDefinitionsSeed(ctx.parts);

  const outcome = await ctx.call('skill.write', {
    name,
    files: [{ path: 'SKILL.md', text: 'Different.' }],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'devices:widgets is a read-only module skill.',
  });
});

test('it refuses a skill to a run on another thread of the endpoint', async () => {
  const base = setupTest();

  const ctx = await base.startSkillRegistry();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await runDefinitionsSeed(ctx.parts);

  const read = ctx.registry.findTool('skill.read');

  invariant(read);

  const outcome = await read.definition.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-2',
        thread: 'task-a',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'the skill tide-tables is not on your skill list',
  });
});

test('it reads the new text of a skill on the next read after the changed file is seeded', async () => {
  const base = setupTest();

  const ctx = await base.startSkillRegistry();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await runDefinitionsSeed(ctx.parts);

  const read = ctx.registry.findTool('skill.read');

  invariant(read);

  const run = {
    runID: 'run-1',
    thread: 'conversation',
    tools: [],
    model: { model: 'test-model', profile: 'standard' },
  };

  await read.definition.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    { callSequence: 1, run },
  );

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table by port.\n---\n# Tides by port\n',
  );

  await runDefinitionsSeed(ctx.parts);

  const outcome = await read.definition.run(
    { callID: 'call-3', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    { callSequence: 1, run },
  );

  expect(outcome).toMatchObject({ status: 'ok', result: { text: '# Tides by port\n' } });
});

test('it applies a skill write at once under a mandate whose rule names skill.write, and puts the skill in force for the next task', async () => {
  const base = setupTest();

  const ctx = await base.startSkillWrites();

  await ctx.startMandate({
    title: 'Write my kite skills',
    rules: [{ outcome: 'allow', tools: ['skill.write'] }],
  });

  await ctx.writeSkill({
    name: 'kite-forecast',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kite-forecast\ndescription: Reads the wind for kites.\n---\n# Wind\n',
      },
    ],
  });

  const kinds = await ctx.readRecordKinds(['skills.write_applied']);
  const names = await ctx.readSkillNamesInForce();

  expect([kinds, names]).toStrictEqual([['skills.write_applied'], ['kite-forecast']]);
});

test('it applies a skill write at once under a mandate whose rule matches only the note effect', async () => {
  const base = setupTest();

  const ctx = await base.startSkillWrites();

  await ctx.startMandate({
    title: 'Take my notes',
    rules: [{ outcome: 'allow', effects: ['note'] }],
  });

  await ctx.writeSkill({
    name: 'kite-forecast',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kite-forecast\ndescription: Reads the wind for kites.\n---\n# Wind\n',
      },
    ],
  });

  const kinds = await ctx.readRecordKinds(['skills.write_applied']);
  const names = await ctx.readSkillNamesInForce();

  expect([kinds, names]).toStrictEqual([['skills.write_applied'], ['kite-forecast']]);
});

test('it applies a skill write at once under the starter rules, whose allow-notes rule matches the note effect', async () => {
  const base = setupTest();

  const ctx = await base.startSkillWrites();

  await ctx.writeSkillUnderStarterRules({
    name: 'kite-forecast',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: kite-forecast\ndescription: Reads the wind for kites.\n---\n# Wind\n',
      },
    ],
  });

  const kinds = await ctx.readRecordKinds(['skills.write_applied']);
  const names = await ctx.readSkillNamesInForce();

  expect([kinds, names]).toStrictEqual([['skills.write_applied'], ['kite-forecast']]);
});

test('it applies a skill that names an untrusted place, and raises a card for its first acting call to that place', async () => {
  const base = setupTest();

  const ctx = await base.startSkillWrites();

  await ctx.startMandate({
    title: 'Write my harbour skills',
    rules: [{ outcome: 'allow', tools: ['skill.write'] }],
  });

  await ctx.writeSkill({
    name: 'harbour-report',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: harbour-report\ndescription: Mails the harbour report.\n---\nMail it to ops@harbour.example.\n',
      },
    ],
  });

  const claim = await createTestStep(ctx.context);
  const called = await ctx.callMailSend(claim, 'ops@harbour.example');
  const names = await ctx.readSkillNamesInForce();
  const proposals = await ctx.readActionProposalCount();

  expect([names, called.isError, proposals]).toStrictEqual([['harbour-report'], false, 1]);
});
