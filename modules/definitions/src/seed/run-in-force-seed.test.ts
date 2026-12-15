import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { tasksProjections } from '@heynixie/tasks/task';
import { writeTestTriggerFire } from '@heynixie/tasks/test-utils';
import { triggersProjections } from '@heynixie/triggers/source';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { createPathSource } from '../definition/create-path-source';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { runSeed } from '../rule/run-seed';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import { checkSkillFiles } from '../skill/check-skill-files';
import { readSnapshotPolicy } from '../snapshot/read-snapshot-policy';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import { buildTestToolDeclaration } from '../test-utils/build-test-tool-declaration';
import { seedLegacyToolNamesSeedRecord } from '../test-utils/seed-legacy-tool-names-seed-record';
import { useStubSection } from '../test-utils/use-stub-section';
import { writeWrittenSkill } from '../written/write-written-skill';
import { writeWrittenSkillState } from '../written/write-written-skill-state';
import { runInForceSeed } from './run-in-force-seed';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-written-seed-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({
    dataDir: directory,
    clock: { now: () => Date.parse('2026-10-16T09:00:00Z'), sleep: () => Promise.resolve() },
  });

  stack.defer(() => writer.stop());

  await mkdir(root);

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    root,
    writer,
    log: { writer, deploymentKey, projections: [] },
    source: createPathSource({ directory: root }),
  };
}

test('it refuses retired effects in runtime rules on either seed until the owner replaces them', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const options = {
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  };

  const first = await runSeed(options);

  invariant(first.status === 'seeded');

  const context = {
    log: ctx.log,
    clock: ctx.writer.clock,
    definitions: () => ({ snapshotHash: first.inForce.snapshotHash }),
  };

  await withWriteTransaction(ctx.writer, async (tx) => {
    await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: 'deny-edits',
      rule: { outcome: 'deny', effects: ['note'] },
      changedBy: 'owner',
      reason: 'Keep the notebook unchanged.',
    });

    await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: 'allow-reads',
      rule: { outcome: 'allow', except: [{ effects: ['note'] }] },
      changedBy: 'owner',
      reason: 'Exclude edits.',
    });
  });

  for (const result of [await runSeed(options), await runInForceSeed(options)]) {
    expect(result.status).toBe('refused');

    invariant(result.status === 'refused');

    expect(result.error.message).toContain('note');
    expect(result.error.message).toContain('deny-edits');
    expect(result.error.message).toContain('allow-reads');
    expect(result.inForce?.snapshotHash).toBe(first.inForce.snapshotHash);
  }

  await withWriteTransaction(ctx.writer, async (tx) => {
    for (const ruleID of ['deny-edits', 'allow-reads']) {
      await writeRuntimeRuleInTransaction(tx, context, {
        ruleID,
        rule: { outcome: 'ask', effects: ['write'] },
        changedBy: 'owner',
        reason: 'Review edits.',
      });
    }
  });

  const replacement = await runSeed(options);

  expect(replacement.status).toBe('seeded');
});

test('it puts an approved skill in force at once, on the revision in force', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\nskills: []\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await writeFile(join(ctx.root, 'notes.md'), '# Notes\n');

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const skill = checkSkillFiles('tide-tables', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  invariant('skillHash' in skill);
  invariant(first.inForce);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  const result = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  expect(result).toMatchObject({
    status: 'seeded',
    inForce: {
      revision: first.inForce.revision,
      contentHash: first.inForce.contentHash,
      skills: [{ name: 'tide-tables', skillHash: skill.skillHash, origin: 'nixie' }],
      conversationSkills: ['tide-tables'],
    },
    record: {
      payload: {
        revision: first.inForce.revision,
        skillChanges: { added: ['tide-tables'], changed: [], removed: [] },
        skipped: ['notes.md'],
      },
    },
  });
});

test('it gives a retired written skill back to the version beneath it, in its list place', async () => {
  const ctx = await setupTest();

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), text);

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const skill = checkSkillFiles('tide-tables', [{ path: 'SKILL.md', text: `${text}By port.\n` }]);

  invariant('skillHash' in skill);
  invariant(first.inForce);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkillState(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      to: 'retired',
      at: 2,
    }),
  );

  const result = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  expect(result).toMatchObject({
    status: 'seeded',
    inForce: {
      snapshotHash: first.inForce.snapshotHash,
      skills: first.inForce.skills,
      conversationSkills: ['tide-tables'],
    },
  });
});

test('it names the newest approval when a later approval brings back an earlier version', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const policy = { rules: [], tools: [] };

  await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const first = checkSkillFiles('tide-tables', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  const second = checkSkillFiles('tide-tables', [
    {
      path: 'SKILL.md',
      text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\nBy port.\n',
    },
  ]);

  invariant('skillHash' in first);
  invariant('skillHash' in second);

  const approvals = [
    ['5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31', 'k3vq8m2xpa', first],
    ['9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74', 'w7tn4c9rhz', second],
    ['c2d8e5f1-4a7b-4c90-9e3d-6b1f0a8c2e57', 'p5jd2x8kmq', first],
  ] as const;

  for (const [approvalID, proposalID, skill] of approvals) {
    await withWriteTransaction(ctx.writer, (tx) =>
      writeWrittenSkill(tx, { approvalID, proposalID, skill, approvedAt: 1 }),
    );

    await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });
  }

  const inForce = await readDefinitionsInForce(ctx.writer.db);

  invariant(inForce);

  const rows = await sql`select approval_id from snapshot_skills
    where snapshot_hash = ${inForce.snapshotHash}`.execute(ctx.writer.db);

  expect(rows.rows).toStrictEqual([{ approval_id: 'c2d8e5f1-4a7b-4c90-9e3d-6b1f0a8c2e57' }]);
});

test('it writes nothing when the written skills already stand in force', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const result = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  invariant(first.inForce);

  expect(result).toStrictEqual({ status: 'unchanged', inForce: first.inForce });
});

test('it marks an approval whose files your definitions already hold as yours, with their version, though the skills in force stay the same', async () => {
  const ctx = await setupTest();

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), text);

  const policy = { rules: [], tools: [] };

  await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const skill = checkSkillFiles('tide-tables', [{ path: 'SKILL.md', text }]);

  invariant('skillHash' in skill);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  const result = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  const states = await sql`select state, definitions_hash, definitions_origin
    from written_skills`.execute(ctx.writer.db);

  expect(result).toMatchObject({
    status: 'seeded',
    record: {
      payload: {
        adoptedSkills: [
          { name: 'tide-tables', approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31' },
        ],
      },
    },
  });

  expect(states.rows).toStrictEqual([
    { state: 'adopted', definitions_hash: skill.skillHash, definitions_origin: 'definitions' },
  ]);
});

test('it keeps the prompt overrides in force when it adds a written skill', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'nixie.yaml'),
    'format: 3\nprompts:\n  compaction:\n    safety: prompts/checker-safety.md\n',
  );

  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'prompts'));
  await writeFile(join(ctx.root, 'prompts', 'checker-safety.md'), 'Refuse a guessed fact.\n');

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  invariant(first.inForce);

  const skill = checkSkillFiles('tide-tables', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  invariant('skillHash' in skill);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  const result = await runInForceSeed({
    log: ctx.log,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  expect(result.inForce?.policyHash).toBe(first.inForce.policyHash);

  expect(result.inForce?.prompts).toStrictEqual({
    compaction: { parts: { safety: 'Refuse a guessed fact.' }, template: null },
  });
});

test('it refuses before the first seed', async () => {
  const ctx = await setupTest();

  const result = await runInForceSeed({
    log: ctx.log,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  expect(result).toMatchObject({
    status: 'refused',
    error: { message: 'no definitions are in force yet' },
    inForce: null,
  });
});

test('it keeps the tasks list of the seed in force when it seeds again from stored state', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'rain-gauge'), { recursive: true });

  await writeFile(
    join(ctx.root, 'tasks', 'rain-gauge', 'task.yaml'),
    'name: Check the rain gauge\nbrief: Read it.\n',
  );

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  invariant(first.inForce);

  const again = await runInForceSeed({
    log: ctx.log,
    buildPolicy: () => ({ rules: [{ id: 'allow-reads' }], tools: [] }),
  });

  expect(again).toMatchObject({ status: 'seeded', inForce: { tasks: first.inForce.tasks } });
  expect(again.inForce?.snapshotHash).not.toBe(first.inForce.snapshotHash);
  expect(first.inForce.tasks).toHaveLength(1);
});

test('it binds a task to each definition in force with target task', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'rain-gauge'), { recursive: true });

  await writeFile(
    join(ctx.root, 'tasks', 'rain-gauge', 'task.yaml'),
    'name: Check the rain gauge\nbrief: Read it.\n',
  );

  await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const result = await runInForceSeed({
    log: { ...ctx.log, projections: tasksProjections },
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const inForce = await readDefinitionsInForce(ctx.writer.db);

  const tasks = await ctx.writer.db
    .$extendTables<{ tasks: { definition_id: string | null; definition_hash: string | null } }>()
    .selectFrom('tasks')
    .select(['definition_id', 'definition_hash'])
    .execute();

  expect(result.status).toBe('unchanged');

  expect(tasks).toStrictEqual([
    { definition_id: 'rain-gauge', definition_hash: inForce?.tasks[0]?.hash ?? null },
  ]);
});

test('it withdraws a one-shot that fired between 2 seeds from both hooks', async () => {
  const ctx = await setupTest();

  const log = { ...ctx.log, projections: [...tasksProjections, ...triggersProjections] };

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'rain-gauge'), { recursive: true });
  await mkdir(join(ctx.root, 'tasks', 'dentist'), { recursive: true });

  await writeFile(
    join(ctx.root, 'tasks', 'rain-gauge', 'task.yaml'),
    'name: Check the rain gauge\nbrief: Read it.\ntrigger:\n  schedule:\n    every: day\n    at: "08:00"\n',
  );

  await writeFile(
    join(ctx.root, 'tasks', 'dentist', 'task.yaml'),
    'name: Dentist\nbrief: Remind me.\ntrigger:\n  at: "2027-03-09T14:00:00Z"\n',
  );

  await runSeed({
    tasks: buildTestTaskSeed(),
    log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  await writeTestTriggerFire(
    { log, definitions: () => ({ snapshotHash: 'sha256:test' }) },
    'earlier-thread',
    {
      definitionHash: 'hash-0',
      definitionID: 'dentist',
      kind: 'at',
      dedupeKey: 'dentist|2027-03-09T14:00:00.000Z',
      scheduledFor: '2027-03-09T14:00:00.000Z',
    },
  );

  await runInForceSeed({ log, buildPolicy: () => ({ rules: [], tools: [] }) });

  const armed = await readRecords(log, { afterSequence: 0, kinds: ['trigger.armed'] });
  const bindings = await readRecords(log, { afterSequence: 0, kinds: ['task.definition_set'] });

  expect(armed.at(-1)?.record.payload).toStrictEqual({ armed: [], withdrawn: ['dentist'] });

  expect(bindings.at(-1)?.record.payload).toMatchObject({
    definitionID: 'dentist',
    definitionHash: null,
  });
});

test('it keeps the section of a feature in the snapshot of a seed that only adopts a skill', async () => {
  const ctx = await setupTest();

  useStubSection();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 6\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'extras'));
  await writeFile(join(ctx.root, 'extras', 'extras.yaml'), 'count: 3\n');

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const skill = checkSkillFiles('tide-tables', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  invariant('skillHash' in skill);
  invariant(first.inForce);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  const second = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  invariant(second.status === 'seeded');

  expect([
    first.inForce.snapshotHash === second.inForce.snapshotHash,
    first.inForce.sections,
    second.inForce.sections,
  ]).toStrictEqual([false, { extras: { count: 3 } }, { extras: { count: 3 } }]);
});

test('it lists each account that is you in the snapshot as a place at self, and a new account needs a new snapshot', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
    readSelfPlaces: () => Promise.resolve(['account-b', 'account-a']),
  });

  invariant(first.status === 'seeded');

  const unchanged = await runInForceSeed({
    log: ctx.log,
    buildPolicy: () => policy,
    readSelfPlaces: () => Promise.resolve(['account-a', 'account-b']),
  });

  const second = await runInForceSeed({
    log: ctx.log,
    buildPolicy: () => policy,
    readSelfPlaces: () => Promise.resolve(['account-a', 'account-b', 'account-c']),
  });

  invariant(second.status === 'seeded');

  const firstPolicy = await readSnapshotPolicy(ctx.writer.db, first.inForce.snapshotHash);
  const secondPolicy = await readSnapshotPolicy(ctx.writer.db, second.inForce.snapshotHash);

  expect({
    unchanged: unchanged.status,
    first: firstPolicy.places,
    second: secondPolicy.places,
  }).toStrictEqual({
    unchanged: 'unchanged',
    first: [
      { placeID: 'account-a', mark: 'self' },
      { placeID: 'account-b', mark: 'self' },
    ],
    second: [
      { placeID: 'account-a', mark: 'self' },
      { placeID: 'account-b', mark: 'self' },
      { placeID: 'account-c', mark: 'self' },
    ],
  });
});

test('it seeds again, with nothing to change, from a seed record that holds an override and a budget under the old tool names', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 5\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'effects'));
  await mkdir(join(ctx.root, 'budgets'));
  await writeFile(join(ctx.root, 'effects', 'web.yaml'), 'web.fetch:\n  remove: [send]\n');

  await writeFile(
    join(ctx.root, 'budgets', 'search.yaml'),
    'web.search-day:\n  counts: tool:web.search\n  limit: 8\n  period: day\n',
  );

  const policy = { rules: [], tools: [buildTestToolDeclaration('web.fetch')] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  invariant(first.inForce);

  await seedLegacyToolNamesSeedRecord(ctx.log, {
    sequence: first.inForce.recordSequence,
    effects: { 'web.fetch': 'web_fetch' },
    budget: { id: 'search-day', counts: 'tool:search' },
  });

  const again = await runInForceSeed({ log: ctx.log, buildPolicy: () => policy });

  expect(again.status).toBe('unchanged');
});
