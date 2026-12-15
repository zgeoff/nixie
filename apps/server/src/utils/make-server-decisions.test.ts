import { expect, onTestFinished, test } from 'bun:test';
import { buildHangUpTool } from '@heynixie/calls';
import { codingActionDeclarations } from '@heynixie/coding';
import { readDefinitionsInForce, readSnapshotPolicy } from '@heynixie/definitions';
import { mcpDefinitionSection } from '@heynixie/mcp';
import { buildPlaceRules } from '@heynixie/policy/place';
import type { Effect, RuleEntry } from '@heynixie/policy/rules';
import { hasQueuedEffect } from '@heynixie/policy/rules';
import {
  buildPolicyCall,
  buildRuleEntry,
  buildTestDecisionPoint,
  readStarterRules,
} from '@heynixie/policy/test-utils';
import { sandboxRunner } from '@heynixie/tasks/runner';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startToolTextNixie } from '../test-utils/read-tool-text';
import { startTestLog } from '../test-utils/start-test-log';
import { makeServerDecisions } from './make-server-decisions';

function setupTest() {
  return {
    startRegistry: async () => {
      const started = await startToolTextNixie({ hasStarterRules: true });

      started.nixie.signalStop();

      await started.nixie.exited;

      const log = await startTestLog(started.nixie.dataDir);

      onTestFinished(() => log.writer.stop());

      const installed = await readDefinitionsInForce(log.writer.db);

      invariant(installed);

      const snapshot = installed.snapshotHash;

      const policy = await readSnapshotPolicy(log.writer.db, snapshot);

      const hangUp = buildHangUpTool(() => {}, { log });

      invariant(sandboxRunner.start);

      const declarations = new Map([
        ...policy.tools,
        [hangUp.name, hangUp.declaration],
        ['task.start/sandbox', sandboxRunner.start.declaration],
      ]);

      const decide = makeServerDecisions({ log, readOwnerAddress: () => Promise.resolve(null) })(
        (name) => declarations.get(name) ?? null,
      );

      return { declarations, snapshot, decide };
    },
    buildDecisions: (effects: readonly Effect[], rules: readonly RuleEntry[]) =>
      buildTestDecisionPoint({
        declaration: { effects, destinations: [], amount: null, content: [], results: {} },
        rules,
      }).decide,
    starter: readStarterRules(),
  };
}

test('it compares every former note call under the starter rules and broad custom grants', async () => {
  const ctx = setupTest();

  const registry = await ctx.startRegistry();

  const expected = {
    read: [
      'account.list',
      'computer.read_file',
      'device.list',
      'device.list_layouts',
      'device.preview',
      'device.read',
      'image.list',
      'image.read',
      'wallet.read',
      'widget.list',
      'widget.preview',
      'widget.read',
    ],
    memory_write: [
      'memory.set_fold',
      'memory.unpin',
      'moment.edit',
      'moment.keep',
      'moment.link',
      'moment.retire',
    ],
    schedule: [
      'coding.watch',
      'device.watch',
      'gmail.wake_cancel',
      'mail.wake_cancel',
      'mail.wake_set',
      'phone.wake_cancel',
      'phone.wake_set',
      'reminder.cancel',
      'reminder.set',
      'reminder.skip',
      'reminder.snooze',
      'reminder.update',
    ],
    delete: ['device.layout_remove', 'forget.retry'],
    write: [
      'call.hang_up',
      'call.ring',
      'coding.message',
      'coding.steer',
      'computer.browser_close',
      'computer.export_file',
      'computer.handover',
      'computer.handover_cancel',
      'computer.write_file',
      'device.layout',
      'device.layout_restore',
      'device.layout_save',
      'device.region',
      'device.set_idle',
      'device.show',
      'file.send',
      'image.import',
      'image.name',
      'image.pin',
      'image.unpin',
      'notebook.edit',
      'notebook.edit_checklist',
      'notebook.link',
      'notebook.retire',
      'notebook.unlink',
      'notebook.unretire',
      'notebook.write',
      'prompt.edit',
      'proposal.withdraw',
      'rule.propose_mandate',
      'skill.edit',
      'skill.retire',
      'skill.write',
      'task.close',
      'task.message',
      'task.report',
      'task.start',
      'task.start/sandbox',
      'turn.end_silently',
      'wallet.cancel',
      'widget.edit',
      'widget.instantiate',
      'widget.publish',
      'widget.retire',
      'widget.send',
      'widget.set_inputs',
      'widget.write',
    ],
  };

  const names = Object.values(expected).flat();

  const broad = (['read', 'write', 'schedule'] as const).map((effect) =>
    buildRuleEntry(`grant-${effect}`, {
      outcome: 'allow',
      effects: [effect],
      destinations: ['@owner'],
    }),
  );

  const customBefore = ctx.buildDecisions(['note'], broad);

  const customAfter = buildTestDecisionPoint({
    rules: broad,
    inputs: { tools: registry.declarations },
    declaration: null,
  });

  const changes = await Promise.all(
    names.map(async (tool) => {
      const call = buildPolicyCall({ tool, toolList: tool.split('/', 1) });

      const before = await customBefore(call);
      const after = await customAfter.decide(call);

      return {
        tool,
        before: before.decision.outcome,
        after: after.decision.outcome,
        rule: after.decision.rule?.id,
      };
    }),
  );

  expect(changes.filter((change) => change.before !== change.after)).toStrictEqual(
    (['read', 'schedule', 'write'] as const).flatMap((effect) =>
      expected[effect].map((tool) => ({
        tool,
        before: 'ask',
        after: 'allow',
        rule: `grant-${effect}`,
      })),
    ),
  );

  const old = ctx.buildDecisions(
    ['note'],
    [
      buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] }),
      buildRuleEntry('allow-coding-input', {
        outcome: 'allow',
        tools: ['coding.steer', 'coding.message'],
        destinations: ['atc:*'],
      }),
    ],
  );

  const decisions = await Promise.all(
    names.map(async (tool) => {
      const call = buildPolicyCall({
        tool,
        toolList: tool.split('/', 1),
        snapshot: registry.snapshot,
      });

      const before = await old(call);
      const after = await registry.decide(call);

      return {
        tool,
        before: before.decision.outcome,
        after: after.decision.outcome,
        rule: after.decision.rule?.id,
      };
    }),
  );

  expect(
    [...registry.declarations, ...codingActionDeclarations]
      .filter(([, value]) => value.effects.includes('note') || value.effects.length === 0)
      .map(([tool]) => tool),
  ).toStrictEqual([]);

  const actual: Record<string, readonly string[] | undefined> = Object.fromEntries(
    names.map((name) => [name, registry.declarations.get(name)?.effects]),
  );

  expect(actual).toStrictEqual(
    Object.fromEntries(
      Object.entries(expected).flatMap(([effect, tools]) => tools.map((name) => [name, [effect]])),
    ),
  );

  expect(decisions.filter((row) => row.before !== 'allow' && row.after === 'allow')).toStrictEqual(
    [],
  );

  expect(decisions.filter((row) => row.before !== 'allow')).toStrictEqual([]);

  expect(decisions.filter((row) => row.before !== row.after)).toStrictEqual([
    { tool: 'device.layout_remove', before: 'allow', after: 'ask', rule: 'ask-permanent-deletes' },
  ]);
});

test('it still allows every queued service write under its own starter rule', async () => {
  const ctx = setupTest();

  const registry = await ctx.startRegistry();

  const writes = [...registry.declarations]
    .filter(
      ([tool, declaration]) =>
        declaration.effects.includes('write') && hasQueuedEffect(declaration.effects, tool),
    )
    .map(([tool]) => tool)
    .toSorted();

  const decisions = await Promise.all(
    writes.map(async (tool) => {
      const call = buildPolicyCall({ tool, toolList: [tool], snapshot: registry.snapshot });

      const result = await registry.decide(call);

      return [tool, result.decision.outcome, result.decision.rule?.id];
    }),
  );

  expect(decisions).toStrictEqual([
    ['actions.log', 'allow', 'slice1.queue-check'],
    ['calendar.cancel_event', 'allow', 'allow-service-writes'],
    ['calendar.change_event', 'allow', 'allow-service-writes'],
    ['calendar.create_event', 'allow', 'allow-service-writes'],
    ['drive.change', 'allow', 'allow-service-writes'],
    ['drive.create', 'allow', 'allow-service-writes'],
    ['gmail.draft', 'allow', 'allow-service-writes'],
    ['gmail.label', 'allow', 'allow-service-writes'],
    ['gmail.wake_set', 'allow', 'allow-wake-rules'],
  ]);
});

test.each([
  'gmail.label',
  'gmail.draft',
  'calendar.create_event',
  'calendar.change_event',
  'calendar.cancel_event',
  'drive.create',
  'drive.change',
])('it still allows %s within the destinations the user set for a task', async (tool) => {
  const ctx = setupTest();

  const decision = buildTestDecisionPoint({
    declaration: {
      effects: ['write'],
      destinations: ['address'],
      amount: null,
      content: [],
      results: {},
    },
    rules: ctx.starter,
    taskDestinations: ['store.example.org'],
  });

  const call = buildPolicyCall({
    tool,
    toolList: [tool],
    context: 'task',
    definitionID: 'store',
    definitionHash: 'store-1',
    sources: ['task'],
  });

  const inside = await decision.decide({ ...call, destinations: [{ value: 'store.example.org' }] });

  const outside = await decision.decide({
    ...call,
    destinations: [{ value: 'other.example.org' }],
  });

  expect([inside.decision.outcome, inside.decision.rule?.id]).toStrictEqual([
    'allow',
    'allow-service-writes',
  ]);

  expect(outside.decision.outcome).toBe('ask');
});

test.each([
  ['widget.publish', 'manage-displays'],
  ['widget.set_inputs', 'manage-displays'],
  ['device.region', 'manage-displays'],
  ['prompt.edit', 'allow-prompts'],
  ['skill.edit', 'allow-skills'],
  ['device.layout_save', 'save-layouts'],
  ['call.ring', 'allow-ringing'],
  ['call.hang_up', 'allow-call-end'],
  ['notebook.write', 'allow-notebook'],
  ['task.start/sandbox', 'allow-tasks'],
])('it asks before %s when the user removes %s', async (tool, id) => {
  const ctx = setupTest();
  const rules = ctx.starter.filter((entry) => entry.id !== id);
  const call = buildPolicyCall({ tool, toolList: tool.split('/', 1) });

  const before = await ctx.buildDecisions(['write'], ctx.starter)(call);
  const after = await ctx.buildDecisions(['write'], rules)(call);

  expect([before.decision.outcome, before.decision.rule?.id]).toStrictEqual(['allow', id]);
  expect(after.decision.outcome).toBe('ask');
});

test.each(['widget.publish', 'device.region', 'device.layout_restore'])(
  'it checks the source of %s and the display change together',
  async (tool) => {
    const ctx = setupTest();
    const domain = 'forecast.test';
    const key = { kind: 'site', domain, subdomains: false } as const;
    const call = buildPolicyCall({ tool, toolList: [tool], destinations: [{ value: domain }] });

    const rules = [
      buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] }),
      buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read', 'fetch'] }),
    ];

    const readRules = buildPlaceRules([{ key, level: 'read' }]).map((entry) =>
      buildRuleEntry(entry.id, entry.rule),
    );

    const actRules = buildPlaceRules([{ key, level: 'act' }]).map((entry) =>
      buildRuleEntry(entry.id, entry.rule),
    );

    const blockRules = buildPlaceRules([{ key, level: 'blocked' }]).map((entry) =>
      buildRuleEntry(entry.id, entry.rule),
    );

    const prepared = { ...call, effects: ['write', 'fetch'] as const };
    const old = { ...call, effects: ['note', 'read'] as const };

    const legacyAct = buildRuleEntry('place-act', {
      outcome: 'allow',
      effects: ['note', 'read'],
      destinations: [domain],
    });

    const before = await ctx.buildDecisions(['note'], rules)(old);
    const trustedBefore = await ctx.buildDecisions(['note'], [...rules, legacyAct])(old);
    const unknown = await ctx.buildDecisions(['write'], ctx.starter)(prepared);
    const read = await ctx.buildDecisions(['write'], [...ctx.starter, ...readRules])(prepared);
    const act = await ctx.buildDecisions(['write'], [...ctx.starter, ...actRules])(prepared);
    const blocked = await ctx.buildDecisions(['write'], [...ctx.starter, ...blockRules])(prepared);

    expect(before.decision.outcome).toBe('ask');
    expect(trustedBefore.decision.outcome).toBe('allow');
    expect(unknown.decision.outcome).toBe('ask');
    expect(read.decision.outcome).toBe('ask');
    expect([act.decision.outcome, act.decision.rule?.id]).toStrictEqual(['allow', 'place-act']);

    expect([blocked.decision.outcome, blocked.decision.rule?.id]).toStrictEqual([
      'deny',
      'place-blocked',
    ]);
  },
);

test('it allows preview saving separately and keeps extra effects from the snapshot', async () => {
  const ctx = setupTest();
  const tool = 'device.preview';
  const call = buildPolicyCall({ tool, toolList: [tool] });
  const save = { ...call, effects: ['read', 'write'] as const };

  const readOnly = ctx.buildDecisions(
    ['read'],
    ctx.starter.filter((entry) => entry.id !== 'allow-preview-saving'),
  );

  const declaration = {
    effects: ['read'] as const,
    destinations: [],
    amount: null,
    content: [],
    results: {},
  };

  const saved = buildTestDecisionPoint({
    declaration,
    rules: ctx.starter,
    inputs: { tools: new Map([[tool, { ...declaration, effects: ['read', 'export'] as const }]]) },
  });

  const preview = await readOnly(call);
  const refused = await readOnly(save);
  const allowed = await ctx.buildDecisions(['read'], ctx.starter)(save);
  const extra = await saved.decide(save);

  expect(preview.decision.outcome).toBe('allow');
  expect(refused.decision.outcome).toBe('ask');

  expect([allowed.decision.outcome, allowed.decision.rule?.id]).toStrictEqual([
    'allow',
    'allow-preview-saving',
  ]);

  expect([extra.decision.outcome, extra.decision.rule?.id]).toStrictEqual(['ask', 'ask-exports']);
});

test.each(['coding.message', 'coding.steer'])(
  'it checks each %s attempt as a send from the coding task',
  async (tool) => {
    const ctx = setupTest();
    const declaration = codingActionDeclarations.get(tool);

    invariant(declaration);

    const call = buildPolicyCall({
      tool,
      toolList: [tool],
      context: 'task',
      sources: ['task'],
      effects: declaration.effects,
      destinations: [{ value: 'atc:session-1' }],
    });

    const local = {
      effects: ['write'] as const,
      destinations: [],
      amount: null,
      content: ['text'],
      results: {},
    };

    const inputs = { tools: new Map([[tool, local]]) };

    const restricted = buildRuleEntry('queue-only', {
      outcome: 'allow',
      effects: ['write'],
      tools: [tool],
    });

    const starter = buildTestDecisionPoint({ declaration, inputs, rules: ctx.starter });
    const queueOnly = buildTestDecisionPoint({ declaration, inputs, rules: [restricted] });

    const bound = await starter.decide(call);
    const other = await starter.decide({ ...call, destinations: [{ value: 'other:session-2' }] });
    const attempt = await queueOnly.decide(call);

    expect(declaration.effects).toStrictEqual(['send']);

    expect([bound.decision.outcome, bound.decision.rule?.id]).toStrictEqual([
      'allow',
      'allow-coding-input',
    ]);

    expect(other.decision.outcome).toBe('ask');
    expect(attempt.decision.outcome).toBe('ask');
  },
);

test('it asks before a queued MCP write that used to rely on the note grant', async () => {
  const ctx = setupTest();
  const tool = 'archive.store';
  const call = buildPolicyCall({ tool, toolList: [tool] });

  const override = mcpDefinitionSection.parse(
    new Map([['mcp/archive.yaml', 'store: { effects: [write] }']]),
  );

  const store = z.object({ effects: z.array(z.literal('write')) });
  const schema = z.object({ archive: z.object({ store }) });
  const archive = schema.parse(override.value).archive;
  const old = buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] });

  const named = buildRuleEntry('save-archive', {
    outcome: 'allow',
    tools: [tool],
    effects: ['write'],
  });

  const before = await ctx.buildDecisions(['note'], [old])(call);
  const after = await ctx.buildDecisions(archive.store.effects, ctx.starter)(call);
  const allowed = await ctx.buildDecisions(archive.store.effects, [...ctx.starter, named])(call);

  expect(before.decision.outcome).toBe('allow');
  expect(hasQueuedEffect(archive.store.effects, tool)).toBe(true);
  expect(after.decision.outcome).toBe('ask');

  expect([allowed.decision.outcome, allowed.decision.rule?.id]).toStrictEqual([
    'allow',
    'save-archive',
  ]);
});
