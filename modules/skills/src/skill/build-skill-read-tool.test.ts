import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildSkillReadTool } from './build-skill-read-tool';
import { loadOrPinTaskSkills } from './load-or-pin-task-skills';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-read-'));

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

test('it returns the instructions without their frontmatter and the list of the other files', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables', 'references'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'references', 'ports.md'), '# Ports\n');
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'convert.py'), 'print(1)\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillReadTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => ['tide-tables'],
  });

  const outcome = await tool.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      skill: 'tide-tables',
      version: seeded.inForce?.skills[0]?.skillHash ?? null,
      text: '# Tides\n',
      files: ['convert.py', 'references/ports.md'],
    },
    skillSighting: { name: 'tide-tables', skillHash: seeded.inForce?.skills[0]?.skillHash ?? '' },
  });
});

test("it labels a skill's text and file list as untrusted, and its name and version as the owner's", async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry([
    buildSkillReadTool({
      log: ctx.log,
      clock: createFakeClock({ startMs: 0 }),
      readInForce: () => null,
      runInForceSeed: () => Promise.resolve(),
      refreshDefinitions: () => Promise.resolve(null),
      readSkillList: () => [],
    }),
  ]);

  const tool = registry.findTool('skill.read');

  invariant(tool);

  expect(tool.definition.declaration.results).toStrictEqual({
    skill: 'owner_data',
    version: 'owner_data',
    text: 'untrusted',
    files: 'untrusted',
  });
});

test('it returns the file at a path inside the skill folder', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables', 'references'), { recursive: true });
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'references', 'ports.md'), '# Ports\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillReadTool({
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
      tool: 'skill.read',
      input: { name: 'tide-tables', path: './references/ports.md' },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      skill: 'tide-tables',
      version: seeded.inForce?.skills[0]?.skillHash ?? null,
      text: '# Ports\n',
      files: [],
    },
  });
});

test.each([
  ['a path that climbs out of the folder', '../bird-log/SKILL.md'],
  ['a path that climbs out through a subfolder', 'references/../../bird-log/SKILL.md'],
  ['an absolute path', '/etc/hostname'],
])('it refuses %s', async (_label, path) => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await mkdir(join(ctx.root, 'skills', 'bird-log'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await writeFile(
    join(ctx.root, 'skills', 'bird-log', 'SKILL.md'),
    '---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n# Birds\n',
  );

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillReadTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => ['tide-tables'],
  });

  const outcome = await tool.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables', path }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: `the path ${path} is outside the skill's folder`,
  });
});

test('it refuses a path the skill has no file at', async () => {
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

  const tool = buildSkillReadTool({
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
      tool: 'skill.read',
      input: { name: 'tide-tables', path: 'ports.md' },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'the skill tide-tables has no file at ports.md',
  });
});

test("it refuses a skill that is off the caller's skill list", async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await mkdir(join(ctx.root, 'skills', 'bird-log'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  await writeFile(
    join(ctx.root, 'skills', 'bird-log', 'SKILL.md'),
    '---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n# Birds\n',
  );

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const tool = buildSkillReadTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => seeded.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(seeded.inForce),
    readSkillList: () => ['tide-tables'],
  });

  const outcome = await tool.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'bird-log' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'task-a',
        logThread: 'task-a',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'the skill bird-log is not on your skill list',
  });
});

test('it reads the version the task first loaded after a seed changes the skill', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  const policy = { rules: [], tools: [] };

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const firstTool = buildSkillReadTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => first.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(first.inForce),
    readSkillList: () => ['tide-tables'],
  });

  await firstTool.run(
    { callID: 'call-1', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'task-a',
        logThread: 'task-a',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table by port.\n---\n# Tides by port\n',
  );

  const second = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => policy,
  });

  const secondTool = buildSkillReadTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => second.inForce,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(second.inForce),
    readSkillList: () => ['tide-tables'],
  });

  const outcome = await secondTool.run(
    { callID: 'call-2', tool: 'skill.read', input: { name: 'tide-tables' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'task-a',
        logThread: 'task-a',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      skill: 'tide-tables',
      version: first.inForce?.skills[0]?.skillHash ?? null,
      text: '# Tides\n',
      files: [],
    },
    skillSighting: { name: 'tide-tables', skillHash: first.inForce?.skills[0]?.skillHash ?? '' },
  });
});

test.each([
  ['a job run whose definition lists the skill', ['tide-tables'], 'tide-tables', 'ok'],
  ['a job run whose definition lists another skill', ['bird-log'], 'tide-tables', 'error'],
  ['a job run whose definition lists no skill', [], 'tide-tables', 'error'],
  ['a worker run that the call gave the skill', ['tide-tables'], 'tide-tables', 'ok'],
  ['a worker run that the call gave another skill', ['bird-log'], 'tide-tables', 'error'],
] as const)(
  'it serves a skill to %s only when its own list names it',
  async (_label, skills, name, status) => {
    const ctx = await setupTest();

    await mkdir(join(ctx.root, 'skills', 'tide-tables'));
    await mkdir(join(ctx.root, 'skills', 'bird-log'));
    await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
    await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

    await writeFile(
      join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
      '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
    );

    await writeFile(
      join(ctx.root, 'skills', 'bird-log', 'SKILL.md'),
      '---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n# Birds\n',
    );

    const seeded = await runSeed({
      tasks: buildTestTaskSeed(),
      log: ctx.log,
      source: ctx.source,
      buildPolicy: () => ({ rules: [], tools: [] }),
    });

    // the thread already pins both skills, as a thread whose first run listed both would
    await loadOrPinTaskSkills(ctx.log, {
      thread: 'task-a',
      inForce: seeded.inForce,
      list: ['bird-log', 'tide-tables'],
    });

    const tool = buildSkillReadTool({
      log: ctx.log,
      clock: createFakeClock({ startMs: 0 }),
      readInForce: () => seeded.inForce,
      runInForceSeed: () => Promise.resolve(),
      refreshDefinitions: () => Promise.resolve(seeded.inForce),
      readSkillList: (run) => run.skills ?? [],
    });

    const outcome = await tool.run(
      { callID: 'call-1', tool: 'skill.read', input: { name }, toolUseID: null },
      {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'task-a',
          logThread: 'task-a',
          tools: [],
          skills,
          model: { model: 'test-model', profile: 'standard' },
        },
      },
    );

    expect(outcome.status).toBe(status);
  },
);
