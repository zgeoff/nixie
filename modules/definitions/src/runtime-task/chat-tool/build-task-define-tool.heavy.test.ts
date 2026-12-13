import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { parseJSONObject, readRecords } from '@heynixie/log/records';
import type { PolicyCall, Rule } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { createConversationTask } from '@heynixie/tasks/task';
import { waitForCondition } from '@heynixie/testing';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildMockToolDefinition,
  testToolTextValues,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readDefinitionVersion } from '../../task/read-definition-version';
import { buildTestDefineInput } from '../../test-utils/build-test-define-input';
import { buildTestTaskSeed } from '../../test-utils/build-test-task-seed';
import { buildTestTaskYaml } from '../../test-utils/build-test-task-yaml';
import { readTestRuntimeTasks } from '../../test-utils/read-test-runtime-tasks';
import { startTestDefinitions } from '../../test-utils/start-test-definitions';
import { readDefinitionForms } from '../read-definition-forms';
import { buildTaskDefineTool } from './build-task-define-tool';

async function setupTest() {
  const ctx = await startTestDefinitions();

  const usable: { now: Record<string, string[]> } = { now: { 'time.now': ['k3x9m2p7qa'] } };

  const tool = buildTaskDefineTool({
    readDefinitions: () => ctx.context,
    readZone: () => Promise.resolve('Europe/Paris'),
    connections: {
      readUsable: () => Promise.resolve(usable.now),
    },
  });

  return {
    ...ctx,
    usable,
    tool,
    resolve: (input: object) =>
      tool.resolveInput?.(parseJSONObject(JSON.stringify(input)), {
        run: buildMockToolContext().run,
      }),
    define: (input: object) => {
      const call = buildMockToolCall({
        tool: 'task.define',
        input: parseJSONObject(JSON.stringify(input)),
      });

      return tool.run(call, buildMockToolContext());
    },
    readHashes: async () => {
      const rows = await readTestRuntimeTasks(ctx.writer);

      return rows.flatMap((row) => (row.definition_hash === null ? [] : [row.definition_hash]));
    },

    // The decision the policy gives a call of the tool under the rules
    decideDefine: async (input: object, rules: readonly Rule[]) => {
      invariant(tool.prepare, 'task.define prepares its call');

      const json = parseJSONObject(JSON.stringify(input));

      const prepared = await tool.prepare(json, buildMockToolContext());

      invariant('destinations' in prepared, 'the prepare reads no result of its own');

      const decide = makeDecisionPoint({
        findDeclaration: (name) => (name === 'task.define' ? tool.declaration : null),
        readInputs: () =>
          Promise.resolve({
            rules: rules.map((rule) => ({ id: rule.id, revision: 1, rule })),
            places: [],
            tools: new Map(),
          }),
        readTaskDestinations: () => Promise.resolve([]),
      });

      const call: PolicyCall = {
        tool: 'task.define',
        toolList: ['task.define'],
        context: 'conversation',
        definitionID: null,
        args: json,
        destinations: [],
        sources: ['owner'],
        at: ctx.clock.now(),
        turnMessageSequence: null,
        snapshot: 'sha256:test',
        ...(prepared.effects === undefined ? {} : { effects: prepared.effects }),
      };

      return decide(call);
    },
    readFiredHash: async () => {
      const [fired] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['trigger.fired'] });

      return z.string().parse(fired?.record.payload['definitionHash']);
    },
    readVersion: (hash: string) => readDefinitionVersion(ctx.writer.db, hash),

    // The sandbox runner starts a definition's task run endpoint on the version's tools, and the
    // guest offers the model what the endpoint lists.
    readRunTools: async (tools: readonly string[]) => {
      const registry = buildToolRegistry(
        ['task.list', 'task.message', 'task.report', 'time.now'].map((name) =>
          buildMockToolDefinition({
            name,
            execution: 'direct',
            declaration: {
              effects: ['read'],
              destinations: [],
              amount: null,
              content: [],
              results: { text: 'owner_data' },
            },
          }),
        ),
        testToolTextValues,
      );

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(ctx.root, '..', 'run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (name) => registry.findTool(name)?.definition.declaration ?? null,
        ),
        log: ctx.log,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readRepeat: () => Promise.resolve(null),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      const run = await endpoint.startRun({
        runID: 'run-fire',
        toolUseMetaKey: null,
        thread: 'run-fire',
        tools: [...tools],
        model: { model: 'claude-test-errands', profile: 'errands' },
      });

      const step = run.startStep('step-fire');

      return withTestToolClient({ target: run.target, token: step.token }, async (client) => {
        const listed = await client.listTools();

        return listed.tools.map((listedTool) => listedTool.name);
      });
    },

    // A run whose list pins time.now to one connection calls the real tool, which the endpoint
    // resolves and decides like any call.
    callDefineFromPinnedRun: async (connections: readonly string[]) => {
      usable.now = { 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] };

      const registry = buildToolRegistry(
        [tool, buildMockToolDefinition({ name: 'time.now', execution: 'direct' })],
        null,
      );

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(ctx.root, '..', 'pinned-run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (name) => registry.findTool(name)?.definition.declaration ?? null,
        ),
        log: ctx.log,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readRepeat: () => Promise.resolve(null),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      const run = await endpoint.startRun({
        runID: 'run-pinned',
        toolUseMetaKey: null,
        thread: 'run-pinned',
        tools: ['task.define', 'time.now'],
        connectionPins: { 'time.now': ['k3x9m2p7qa'] },
        model: { model: 'claude-test-errands', profile: 'errands' },
      });

      const step = run.startStep('step-pinned');

      return withTestToolClient({ target: run.target, token: step.token }, async (client) => {
        const called = await client.callTool({
          name: 'task.define',
          arguments: { ...buildTestDefineInput({ tools: ['time.now'] }), connections },
        });

        return JSON.stringify(called.content);
      });
    },
    runFireAt: async (instant: string) => {
      const controller = new AbortController();

      const source = buildScheduleSource({
        db: ctx.writer.db,
        clock: ctx.clock,
        readZone: () => Promise.resolve('UTC'),
        readLastMessageAt: () => Promise.resolve(null),
      });

      onTestFinished(async () => {
        controller.abort();

        await source.stop();
      });

      await source.start({
        cursor: null,
        deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
        reportHealth: () => {},
        signal: controller.signal,
      });

      await waitForCondition(() => ctx.clock.countPending() === 1);

      ctx.clock.advance(Date.parse(instant) - ctx.clock.now());

      await waitForCondition(async () => {
        const fired = await readRecords(ctx.log, { afterSequence: 0, kinds: ['trigger.fired'] });

        return fired.length === 1;
      });
    },
  };
}

test('it declares the schedule effect and runs direct', async () => {
  const ctx = await setupTest();

  expect([ctx.tool.declaration.effects, ctx.tool.execution]).toStrictEqual([
    ['schedule'],
    'direct',
  ]);
});

test('it defines a task and returns its ID, words, next fire, short change ID and rule card', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({}));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      definitionID: 'water-the-tomatoes',
      rendered: 'every Friday at 08:00 (Europe/Paris)',
      next: expect.any(String),
      changeID: expect.any(String),
      ruleProposal: expect.any(String),
    },
  });
});

test('it adds the matching memory to the result of a define as related, from the name and the brief', async () => {
  const ctx = await setupTest();

  const read = mock<(text: string) => Promise<{ shortID: string; text: string }[]>>(() =>
    Promise.resolve([{ shortID: 'k3m9q2xzab', text: 'The tomatoes are in the greenhouse' }]),
  );

  const tool = buildTaskDefineTool({
    readDefinitions: () => ctx.context,
    readZone: () => Promise.resolve('Europe/Paris'),
    relatedMemory: { read, timeoutMs: 1000, log: mock<RelatedMemoryLookup['log']>() },
  });

  await ctx.seed();

  const defineInput = buildTestDefineInput({ name: 'Water the tomatoes', brief: 'Water them.' });
  const input = parseJSONObject(JSON.stringify(defineInput));

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'task.define', input }),
    buildMockToolContext(),
  );

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { related: [{ shortID: 'k3m9q2xzab', text: 'The tomatoes are in the greenhouse' }] },
  });

  expect(read.mock.calls).toStrictEqual([['Water the tomatoes\nWater them.']]);
});

test('it stores an at without an offset with the offset of the owner zone', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await ctx.define(
    buildTestDefineInput({
      name: 'Book the dentist',
      brief: 'Book the dentist.',
      trigger: { at: '2027-03-12T08:00' },
    }),
  );

  const hashes = await ctx.readHashes();
  const forms = await readDefinitionForms(ctx.writer.db, hashes);

  expect([...forms.values()].map((form) => form.trigger)).toStrictEqual([
    { at: '2027-03-12T08:00:00+01:00' },
  ]);
});

test('it returns ID_TAKEN for an ID that the repo holds', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ brief: 'Water them well.' }));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'ID_TAKEN' } },
    refusalCode: 'ID_TAKEN',
  });
});

test('it returns NOT_FOUND for a replacement of a definition that does not exist', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ definitionID: 'feed-the-cat' }));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'NOT_FOUND' } },
    refusalCode: 'NOT_FOUND',
  });
});

test('it returns UNCHANGED for a replacement that holds the version in force', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ definitionID: 'water-the-tomatoes' }));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'UNCHANGED' } },
    refusalCode: 'UNCHANGED',
  });
});

test('it returns FILE_ONLY_KEYS for a replacement of a definition that holds an instructions file', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml(), {
    'instructions.md': 'Water the tomatoes at the roots.\n',
  });

  await ctx.seed();

  const outcome = await ctx.define(
    buildTestDefineInput({ definitionID: 'water-the-tomatoes', brief: 'Water them well.' }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'FILE_ONLY_KEYS' } },
    refusalCode: 'FILE_ONLY_KEYS',
  });
});

test('it returns ONE_SHOT_OVER_REPO for a one-shot over a definition that the repo holds', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  const outcome = await ctx.define({
    ...buildTestDefineInput({ definitionID: 'water-the-tomatoes' }),
    trigger: { at: '2027-03-12T08:00:00+01:00' },
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'ONE_SHOT_OVER_REPO' } },
    refusalCode: 'ONE_SHOT_OVER_REPO',
  });
});

test('it returns INVALID with the reasons for a version that a start refuses', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ tools: ['files.write'] }));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'INVALID', reasons: expect.any(Array) } },
    refusalCode: 'INVALID',
  });
});

test('it refuses unknown tools before a request to write self-notes can ask for approval', async () => {
  const ctx = await setupTest();

  const input = await ctx.resolve(
    buildTestDefineInput({ memory: 'self_notes', tools: ['time.now', 'time.later', 'absent.*'] }),
  );

  invariant(input?.status === 'ok');

  const prepared = await ctx.tool.prepare?.(input.input, buildMockToolContext());

  expect(prepared).toStrictEqual({
    result: {
      refused: {
        code: 'INVALID',
        reasons: ['the tool time.later is unknown', 'the tool absent.* is unknown'],
      },
    },
    refusalCode: 'INVALID',
  });
});

test('it still asks for self-notes with renamed tools, SDK names and configured MCP tools', async () => {
  const ctx = await setupTest();

  const definitions = { ...ctx.context, ...buildTestTaskSeed(['tracker']) };

  const tool = buildTaskDefineTool({
    readDefinitions: () => definitions,
    readZone: () => Promise.resolve('UTC'),
  });

  const input = buildTestDefineInput({
    memory: 'self_notes',
    tools: ['tasks.list', 'mcp__nixie__time_now', 'tracker.*', 'tracker.item_get'],
  });

  const prepared = await tool.prepare?.(
    parseJSONObject(JSON.stringify(input)),
    buildMockToolContext(),
  );

  expect(prepared).toStrictEqual({ destinations: [], effects: ['schedule', 'policy_widen'] });
});

test('it waits for definitions before requesting approval', async () => {
  const tool = buildTaskDefineTool({
    readDefinitions: () => null,
    readZone: () => Promise.resolve('UTC'),
  });

  const input = buildTestDefineInput({ memory: 'self_notes', tools: ['time.now'] });

  const prepared = await tool.prepare?.(
    parseJSONObject(JSON.stringify(input)),
    buildMockToolContext(),
  );

  expect(prepared).toStrictEqual({
    status: 'error',
    message: 'Task definitions are not ready yet. Try again shortly.',
  });
});

test('it defines a task that sets self notes and reads the grant back', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ memory: 'self_notes' }));
  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect([outcome.status, version?.memory]).toStrictEqual(['ok', 'self_notes']);
});

test('it declares policy_widen for a call that sets self notes, so the call asks', async () => {
  const ctx = await setupTest();

  const prepare = ctx.tool.prepare;

  invariant(prepare);

  const context = buildMockToolContext();

  const inputs = ['self_notes', 'read', 'none'].map((memory) =>
    buildTestDefineInput({ memory: z.enum(['none', 'read', 'self_notes']).parse(memory) }),
  );

  const prepared = await Promise.all(
    inputs.map((input) => prepare(parseJSONObject(JSON.stringify(input)), context)),
  );

  expect(prepared).toStrictEqual([
    { destinations: [], effects: ['schedule', 'policy_widen'] },
    { destinations: [] },
    { destinations: [] },
  ]);
});

test('it asks before a define that sets self notes applies, though an allow rule covers a plain define', async () => {
  const ctx = await setupTest();

  const rules = [
    { id: 'allow-schedule', outcome: 'allow', effects: ['schedule'] },
  ] satisfies Rule[];

  const plain = await ctx.decideDefine(buildTestDefineInput({}), rules);
  const granting = await ctx.decideDefine(buildTestDefineInput({ memory: 'self_notes' }), rules);

  expect([
    [plain.decision.outcome, plain.decision.cause],
    [granting.decision.outcome, granting.decision.cause],
  ]).toStrictEqual([
    ['allow', undefined],
    ['ask', 'always_ask'],
  ]);
});

test('it denies a define that sets self notes under a deny rule on schedule', async () => {
  const ctx = await setupTest();

  const granting = await ctx.decideDefine(buildTestDefineInput({ memory: 'self_notes' }), [
    { id: 'allow-schedule', outcome: 'allow', effects: ['schedule'] },
    { id: 'deny-schedule', outcome: 'deny', effects: ['schedule'] },
  ]);

  expect([granting.decision.outcome, granting.decision.stage]).toStrictEqual(['deny', 3]);
});

test.each([
  ['the tools it lists as nixie names them', ['task.list', 'time.now']],
  [
    'the tools it lists as the tool list shows them',
    ['mcp__nixie__task_list', 'mcp__nixie__time_now'],
  ],
  ['the base tools beside the one tool it lists', ['mcp__nixie__time_now']],
])('it offers the scheduled task run of a definition from chat %s', async (_form, tools) => {
  const ctx = await setupTest();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  await ctx.seed();

  await createConversationTask(ctx.tasks);

  const tool = buildTaskDefineTool({
    readDefinitions: () => ctx.context,
    readZone: () => Promise.resolve('UTC'),
  });

  const input = parseJSONObject(
    JSON.stringify({
      name: 'Check the tide times',
      brief: 'Read the tide table and report the next high tide.',
      trigger: {
        schedule: { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] }, zone: 'owner' },
      },
      tools,
    }),
  );

  const defined = await tool.run(
    buildMockToolCall({ tool: 'task.define', input }),
    buildMockToolContext(),
  );

  invariant(defined.status === 'ok', 'task.define accepted the definition');

  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const hash = await ctx.readFiredHash();
  const version = await ctx.readVersion(hash);

  invariant(version, 'the fired version is stored');

  const offered = await ctx.readRunTools(version.tools);

  expect(offered).toStrictEqual(['task.list', 'task.message', 'task.report', 'time.now']);
});

test('it refuses a schedule that mixes fields with the field and a fix', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(
    buildTestDefineInput({
      trigger: { schedule: { repeat: { frequency: 'daily' }, zone: 'owner', catchUp: 'once' } },
    }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      refused: {
        code: 'AT_REQUIRED',
        path: 'trigger.schedule.repeat.at',
        sentence: expect.stringContaining('add repeat.at'),
      },
    },
    refusalCode: 'AT_REQUIRED',
  });
});

test('it defines a task that fires hourly in the hours of weekdays', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(
    buildTestDefineInput({
      trigger: {
        schedule: {
          repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
          hours: { from: '09:00', until: '17:00' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      definitionID: 'water-the-tomatoes',
      rendered: 'every hour, on weekdays between 09:00 and 17:00 (Europe/Paris)',
      next: expect.any(String),
      changeID: expect.any(String),
      ruleProposal: expect.any(String),
    },
  });
});

test('it returns INVALID for a name with an empty slug', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ name: '!!!' }));

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'INVALID', reasons: expect.any(Array) } },
    refusalCode: 'INVALID',
  });
});

test('it resets the model to the default when a change omits it', async () => {
  const ctx = await setupTest();

  await ctx.seed();
  await ctx.define(buildTestDefineInput({ model: 'second-look' }));

  await ctx.define(
    buildTestDefineInput({
      definitionID: 'water-the-tomatoes',
      brief: 'Water them well.',
    }),
  );

  const hashes = await ctx.readHashes();

  const latest = hashes.at(-1);

  const stored =
    await sql`select form from task_definition_versions where definition_hash = ${latest}`.execute(
      ctx.writer.db,
    );

  const forms = stored.rows.map((row) => z.object({ form: z.string() }).parse(row).form);

  expect(forms.map((form): unknown => JSON.parse(form))).not.toContainEqual(
    expect.objectContaining({ model: expect.anything() }),
  );
});

test('it returns an error for an input that breaks the schema', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define({ name: 'Water the tomatoes' });

  expect(outcome.status).toBe('error');
});

test('it resolves the omitted connections before approval, so an account that connects later never joins the job', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const input = buildTestDefineInput({ tools: ['time.now'] });

  const resolved = await ctx.resolve(input);

  ctx.usable.now = { 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] };

  const approved = resolved?.status === 'ok' ? resolved.input : {};

  await ctx.define(approved);

  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect([resolved, version?.connections]).toStrictEqual([
    {
      status: 'ok',
      input: parseJSONObject(
        JSON.stringify({ ...input, connections: { 'time.now': ['k3x9m2p7qa'] } }),
      ),
    },
    { 'time.now': ['k3x9m2p7qa'] },
  ]);
});

test('it saves the pins the approval showed when an account gains another tool while the approval waits', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  ctx.usable.now = { 'time.now': ['k3x9m2p7qa'], 'task.message': [] };

  const resolved = await ctx.resolve(buildTestDefineInput({ tools: ['time.now', 'task.message'] }));

  ctx.usable.now = { 'time.now': ['k3x9m2p7qa'], 'task.message': ['k3x9m2p7qa'] };

  const approved = resolved?.status === 'ok' ? resolved.input : {};

  await ctx.define(approved);

  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect(version?.connections).toStrictEqual({ 'time.now': ['k3x9m2p7qa'], 'task.message': [] });
});

test('it pins a tool to no account of a definition that was approved when none was connected', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  ctx.usable.now = { 'time.now': [] };

  const resolved = await ctx.resolve(buildTestDefineInput({ tools: ['time.now'] }));

  ctx.usable.now = { 'time.now': ['k3x9m2p7qa'] };

  const approved = resolved?.status === 'ok' ? resolved.input : {};

  await ctx.define(approved);

  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect(version?.connections).toStrictEqual({ 'time.now': [] });
});

test('it leaves the input of a call that lists no connector tool as it is', async () => {
  const ctx = await setupTest();

  const input = buildTestDefineInput({ tools: ['task.list'] });

  const resolved = await ctx.resolve(input);

  expect(resolved).toStrictEqual({
    status: 'ok',
    input: parseJSONObject(JSON.stringify(input)),
  });
});

test('it refuses before approval a call that names a connection no listed tool can use, so one that becomes usable later is never saved unseen', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const resolved = await ctx.resolve({
    ...buildTestDefineInput({ tools: ['time.now'] }),
    connections: ['p8d2v6n4rc'],
  });

  expect(resolved).toStrictEqual({
    status: 'error',
    message: 'You cannot use p8d2v6n4rc, so the task cannot be pinned to it.',
  });
});

test('it refuses to save an approved call whose connections the host never resolved, and saves no version', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define({
    ...buildTestDefineInput({ tools: ['time.now'] }),
    connections: ['k3x9m2p7qa'],
  });

  const hashes = await ctx.readHashes();

  expect([outcome, hashes]).toStrictEqual([
    {
      status: 'ok',
      result: {
        refused: {
          code: 'connections_unresolved',
          path: 'connections',
          sentence:
            'The connections of this call were not resolved before its approval. Call again.',
        },
      },
      refusalCode: 'connections_unresolved',
    },
    [],
  ]);
});

test('it denies at stage 2 a define that pins a tool to a connection that the list of its run does not allow it', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const text = await ctx.callDefineFromPinnedRun(['p8d2v6n4rc']);

  expect(text).toContain('cannot define a job');
});

test('it lets a define that pins a tool to the connection of its run pass stage 2', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const text = await ctx.callDefineFromPinnedRun(['k3x9m2p7qa']);

  expect(text).not.toContain('cannot define a job');
});

test('it replaces the named connections of a call that lists no connector tool with an empty pin map', async () => {
  const ctx = await setupTest();

  const input = { ...buildTestDefineInput({ tools: ['task.list'] }), connections: ['k3x9m2p7qa'] };

  const resolved = await ctx.resolve(input);

  expect(resolved).toStrictEqual({
    status: 'ok',
    input: parseJSONObject(JSON.stringify({ ...input, connections: {} })),
  });
});

test('it saves the continuing context chosen in a conversation', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ context: 'continuing' }));
  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect([outcome.status, version?.context]).toStrictEqual(['ok', 'continuing']);
});

test('it replaces a continuing definition with fresh context when context is omitted', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', `${buildTestTaskYaml()}context: continuing\n`);
  await ctx.seed();

  const outcome = await ctx.define(buildTestDefineInput({ definitionID: 'water-the-tomatoes' }));
  const hashes = await ctx.readHashes();
  const version = await readDefinitionVersion(ctx.writer.db, hashes[0] ?? '');

  expect([outcome.status, version?.context]).toStrictEqual(['ok', 'fresh']);
});
