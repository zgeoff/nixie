import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, readWrittenSkills, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildSkillWriteTool } from './build-skill-write-tool';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-write-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(join(root, 'skills'), { recursive: true });

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    root,
    log: { writer, deploymentKey, projections: [] },
    source: createPathSource({ directory: root }),
  };
}

test("it writes no skill when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const registry = buildToolRegistry(
    [
      buildSkillWriteTool({
        log: ctx.log,
        clock: createFakeClock({ startMs: 0 }),
        readInForce: () => seeded.inForce,
        runInForceSeed: () => Promise.resolve(),
        refreshDefinitions: () => Promise.resolve(seeded.inForce),
        readSkillList: () => [],
      }),
    ],
    testToolTextValues,
  );

  const tool = registry.findTool('skill.write');

  invariant(tool);

  const outcome = await tool.definition
    .run(
      {
        callID: 'call-1',
        tool: 'skill.write',
        input: {
          name: 'tide-tables',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
            },
          ],
        },
        toolUseID: null,
      },
      {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'conversation',
          tools: [],
          model: { model: 'test-model', profile: 'standard' },
          requireUncut: () =>
            Promise.reject(new Error('a forget finished after the step claimed the task')),
        },
      },
    )
    .catch((error: unknown) => error);

  const written = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  expect({ outcome, written }).toStrictEqual({ outcome: expect.any(Error), written: [] });
});

test('it applies a new skill with no check of a number the owner never typed, and records the run that wrote it', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const registry = buildToolRegistry(
    [
      buildSkillWriteTool({
        log: ctx.log,
        clock: createFakeClock({ startMs: 0 }),
        readInForce: () => seeded.inForce,
        runInForceSeed: () => Promise.resolve(),
        refreshDefinitions: () => Promise.resolve(seeded.inForce),
        readSkillList: () => [],
      }),
    ],
    testToolTextValues,
  );

  const tool = registry.findTool('skill.write');

  invariant(tool);

  const outcome = await tool.definition.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\nText +61455555555 at high tide.\n',
          },
        ],
      },
      toolUseID: null,
    },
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

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  invariant(outcome.status === 'ok');

  expect(outcome.result).toStrictEqual({
    status: 'applied',
    message:
      'applied tide-tables; it is in force for new tasks. Call skill.reload with tide-tables to ' +
      'use it in this conversation.',
  });

  expect(tool.parseOutput(outcome.result)).toStrictEqual({ isValid: true });

  expect(records.map((entry) => entry.record)).toMatchObject([
    {
      thread: 'conversation',
      definitions: { snapshotHash: seeded.inForce?.snapshotHash },
      payload: {
        writeID: expect.any(String),
        approvalID: expect.any(String),
        name: 'tide-tables',
        skillHash: expect.toSatisfy((hash: string) => /^[0-9a-f]{64}$/u.test(hash)),
        baseHash: null,
        rule: null,
        provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
      },
    },
  ]);
});

test('it adds the matching memory to the result of an applied write as related, from the name and the files', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const read = mock<(text: string) => Promise<{ shortID: string; text: string }[]>>(() =>
    Promise.resolve([{ shortID: 'k3m9q2xzab', text: 'Tide tables come from the harbour office' }]),
  );

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
    relatedMemory: { read, timeoutMs: 1000, log: mock<RelatedMemoryLookup['log']>() },
  });

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: { name: 'tide-tables', files: [{ path: 'SKILL.md', text }] },
      toolUseID: null,
    },
    {
      callSequence: 1,
      allowedBy: { id: 'allow-skill-writes', revision: 3 },
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      status: 'applied',
      related: [{ shortID: 'k3m9q2xzab', text: 'Tide tables come from the harbour office' }],
    },
  });

  expect(read.mock.calls).toStrictEqual([[`tide-tables\n${text}`]]);
});

test('it records the version in force that a change to a skill would replace', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => ['tide-tables'],
  });

  await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide table by port.\n---\n# Tides\n',
          },
        ],
      },
      toolUseID: null,
    },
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

  const applied = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  expect(applied.map((entry) => entry.record.payload)).toMatchObject([
    { baseHash: seeded.inForce?.skills[0]?.skillHash ?? null },
  ]);
});

test('it refuses 2 files at one path, and writes nothing', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
          },
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide chart.\n---\n# Charts\n',
          },
        ],
      },
      toolUseID: null,
    },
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

  const proposals = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'the skill fails the seed checks: skills/tide-tables/SKILL.md: the path names a file that an earlier path names',
  });

  expect(proposals).toStrictEqual([]);
});

test('it refuses a skill that fails a seed check, and writes nothing', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: `---\nname: tide-tables\ndescription: Reads a tide table.\n---\nRead ${String.fromCodePoint(0x20_2e)}the table\n`,
          },
        ],
      },
      toolUseID: null,
    },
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

  const proposals = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'the skill fails the seed checks: skills/tide-tables/SKILL.md: line 5 holds U+202E, a hidden or bidirectional control character',
  });

  expect(proposals).toStrictEqual([]);
});

test('it refuses a skill with every problem the seed checks find, and writes nothing', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          { path: 'SKILL.md', text: '# Tides\n' },
          {
            path: 'references/ports.md',
            text: `Read ${String.fromCodePoint(0x20_2e)}the ports\n`,
          },
        ],
      },
      toolUseID: null,
    },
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

  const proposals = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'the skill fails the seed checks: skills/tide-tables/SKILL.md: the file does not open with YAML frontmatter between --- lines; skills/tide-tables/references/ports.md: line 1 holds U+202E, a hidden or bidirectional control character',
  });

  expect(proposals).toStrictEqual([]);
});

test('it refuses files that match the version in force', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => ['tide-tables'],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
          },
        ],
      },
      toolUseID: null,
    },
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

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'the files match the version of tide-tables in force',
  });
});

test('it refuses a write before the first seed', async () => {
  const ctx = await setupTest();

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(null),
    readSkillList: () => [],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'tide-tables',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
          },
        ],
      },
      toolUseID: null,
    },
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

  expect(outcome).toStrictEqual({ status: 'error', message: 'no definitions are in force yet' });
});

test('it applies a skill at once, and records the rule that allowed it', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const seeds: string[] = [];

  const registry = buildToolRegistry(
    [
      buildSkillWriteTool({
        log: ctx.log,
        clock: createFakeClock({ startMs: 1_794_550_000_000 }),
        readInForce: () => seeded.inForce,
        runInForceSeed: () => {
          seeds.push('seed');

          return Promise.resolve();
        },
        refreshDefinitions: () => Promise.resolve(seeded.inForce),
        readSkillList: () => [],
      }),
    ],
    testToolTextValues,
  );

  const tool = registry.findTool('skill.write');

  invariant(tool);

  const outcome = await tool.definition.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'kite-forecast',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: kite-forecast\ndescription: Reads the wind for kites.\n---\n# Wind\n',
          },
        ],
      },
      toolUseID: null,
    },
    {
      callSequence: 1,
      allowedBy: { id: 'allow-skill-writes', revision: 3 },
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  const written = await readWrittenSkills(ctx.log.writer.db);

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_applied'],
  });

  const [stored] = written;

  invariant(outcome.status === 'ok');
  invariant(stored, 'the write stored a skill');

  expect(outcome.result).toStrictEqual({
    status: 'applied',
    message:
      'applied kite-forecast; it is in force for new tasks. Call skill.reload with ' +
      'kite-forecast to use it in this conversation.',
  });

  expect(tool.parseOutput(outcome.result)).toStrictEqual({ isValid: true });

  expect(written).toStrictEqual([
    {
      approvalID: expect.any(String),
      proposalID: expect.any(String),
      name: 'kite-forecast',
      skillHash: expect.toSatisfy((hash: string) => /^[0-9a-f]{64}$/u.test(hash)),
      base: null,
      definitions: null,
      approvedAt: 1_794_550_000_000,
    },
  ]);

  expect(
    records.map((entry) => [entry.record.kind, entry.record.thread, entry.record.payload]),
  ).toStrictEqual([
    [
      'skills.write_applied',
      'conversation',
      {
        writeID: stored.proposalID,
        approvalID: stored.approvalID,
        name: 'kite-forecast',
        skillHash: stored.skillHash,
        baseHash: null,
        rule: { id: 'allow-skill-writes', revision: 3 },
        provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
      },
    ],
  ]);

  expect(seeds).toStrictEqual(['seed']);
});

test('it applies a skill that names a place the owner never typed', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
  });

  const outcome = await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'kite-report',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: kite-report\ndescription: Mails the kite report.\n---\nMail it to wind@example.net.\n',
          },
        ],
      },
      toolUseID: null,
    },
    {
      callSequence: 1,
      allowedBy: { id: 'allow-skill-writes', revision: 1 },
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  const written = await readWrittenSkills(ctx.log.writer.db);

  invariant(outcome.status === 'ok');

  expect(outcome.result['status']).toBe('applied');
  expect(written).toHaveLength(1);
});

test('it refuses a skill whose version in force moved since the call read it', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => [],
  });

  const context = {
    callSequence: 1,
    allowedBy: { id: 'allow-skill-writes', revision: 1 },
    run: {
      runID: 'run-1',
      thread: 'conversation',
      tools: [],
      model: { model: 'test-model', profile: 'standard' },
    },
  };

  await tool.run(
    {
      callID: 'call-1',
      tool: 'skill.write',
      input: {
        name: 'kite-forecast',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: kite-forecast\ndescription: Reads the wind for kites.\n---\n# Wind\n',
          },
        ],
      },
      toolUseID: null,
    },
    context,
  );

  const outcome = await tool.run(
    {
      callID: 'call-2',
      tool: 'skill.write',
      input: {
        name: 'kite-forecast',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: kite-forecast\ndescription: Reads the wind and the tide for kites.\n---\n# Wind\n',
          },
        ],
      },
      toolUseID: null,
    },
    context,
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'kite-forecast changed since you read it, so nothing was written. Read it again with skill.read',
  });
});

test('it describes a write as in force for new tasks once it returns, and no approval of each one', async () => {
  const ctx = await setupTest();

  const tool = buildSkillWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(null),
    readSkillList: () => [],
  });

  expect(tool.description).toInclude('It is in force for new tasks once it returns');
  expect(tool.description).not.toInclude('approves each proposal');
});
