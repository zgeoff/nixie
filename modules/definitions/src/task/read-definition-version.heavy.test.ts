import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import {
  buildMockToolDefinition,
  testToolTextValues,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { seedTaskVersions } from '../test-utils/seed-task-versions';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { readDefinitionVersion } from './read-definition-version';

async function setupTest() {
  const ctx = await startTestDefinitions();

  return {
    ...ctx,
    readVersion: (hash: string) => readDefinitionVersion(ctx.writer.db, hash),

    // The sandbox runner starts a definition's task run endpoint on the version's tools, and the
    // guest offers the model what the endpoint lists.
    readRunTools: async (tools: readonly string[]) => {
      const registry = buildToolRegistry(
        ['task.list', 'task.message', 'task.report', 'time.now', 'web.fetch'].map((name) =>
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
        logThread: 'run-fire',
        tools: [...tools],
        model: { model: 'claude-test-errands', profile: 'errands' },
      });

      const step = run.startStep('step-fire');

      return withTestToolClient({ target: run.target, token: step.token }, async (client) => {
        const listed = await client.listTools();

        return listed.tools.map((listedTool) => listedTool.name);
      });
    },
  };
}

test.each([
  { form: 'the SDK name', tools: ['mcp__nixie__task_list', 'mcp__nixie__time_now'], extra: [] },
  { form: 'an old SDK name', tools: ['mcp__nixie__tasks_list', 'mcp__nixie__time_now'], extra: [] },
  { form: 'an old dotted name', tools: ['tasks.list', 'time.now'], extra: [] },
  {
    form: 'an old name that gains a dot',
    tools: ['tasks.list', 'time.now', 'web_fetch'],
    extra: ['web.fetch'],
  },
])('it offers the task run of a version stored with $form the tools it lists', async (row) => {
  const ctx = await setupTest();

  const [seeded] = await seedTaskVersions(ctx.writer, [
    {
      definitionID: 'check-the-tide-times',
      name: 'Check the tide times',
      brief: 'Read the tide table and report the next high tide.',
      tools: row.tools,
    },
  ]);

  invariant(seeded, 'the version is stored');

  const version = await ctx.readVersion(seeded.definitionHash);

  invariant(version, 'the version reads back');

  const offered = await ctx.readRunTools(version.tools);

  expect(offered.toSorted()).toStrictEqual(
    ['task.list', 'task.message', 'task.report', 'time.now', ...row.extra].toSorted(),
  );
});
